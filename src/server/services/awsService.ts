import { STSClient, AssumeRoleCommand, type Credentials } from '@aws-sdk/client-sts';
import {
  EC2Client,
  DescribeInstancesCommand,
  DescribeVolumesCommand,
  StopInstancesCommand,
  StartInstancesCommand,
} from '@aws-sdk/client-ec2';
import { CostExplorerClient, GetCostAndUsageCommand } from '@aws-sdk/client-cost-explorer';
import { CloudWatchClient, GetMetricStatisticsCommand } from '@aws-sdk/client-cloudwatch';

const ROLE_ARN_REGEX = /^arn:aws(?:-[a-z]+)?:iam::(\d{12}):role\/[\w+=,.@/-]{1,128}$/;

export function validateRoleArn(roleArn: string): { valid: boolean; accountId: string | null } {
  const match = roleArn.trim().match(ROLE_ARN_REGEX);
  if (!match) {
    return { valid: false, accountId: null };
  }
  return { valid: true, accountId: match[1] };
}

export function getIamPolicyTemplates(externalId: string) {
  const cloudShieldPrincipal =
    process.env.CLOUDSHIELD_AWS_ACCOUNT_ID || '123456789012';

  const trustPolicy = {
    Version: '2012-10-17',
    Statement: [
      {
        Effect: 'Allow',
        Principal: {
          AWS: `arn:aws:iam::${cloudShieldPrincipal}:root`,
        },
        Action: 'sts:AssumeRole',
        Condition: {
          StringEquals: {
            'sts:ExternalId': externalId,
          },
        },
      },
    ],
  };

  const readOnlyPolicy = {
    Version: '2012-10-17',
    Statement: [
      {
        Sid: 'CloudShieldReadOnlyFinOps',
        Effect: 'Allow',
        Action: [
          'ce:GetCostAndUsage',
          'ce:GetCostForecast',
          'ec2:DescribeInstances',
          'ec2:DescribeVolumes',
          'ec2:DescribeTags',
          'cloudwatch:GetMetricStatistics',
          'rds:DescribeDBInstances',
        ],
        Resource: '*',
      },
    ],
  };

  const scopedProtectionPolicy = {
    Version: '2012-10-17',
    Statement: [
      ...readOnlyPolicy.Statement,
      {
        Sid: 'CloudShieldScopedNonProdComputeControl',
        Effect: 'Allow',
        Action: ['ec2:StopInstances', 'ec2:StartInstances'],
        Resource: 'arn:aws:ec2:*:*:instance/*',
        Condition: {
          StringEquals: {
            'aws:ResourceTag/CloudShieldProtected': 'eligible',
          },
          StringNotEquals: {
            'aws:ResourceTag/Environment': 'production-critical',
          },
        },
      },
    ],
  };

  return {
    trustPolicy,
    readOnlyPolicy,
    scopedProtectionPolicy,
  };
}

export async function assumeCrossAccountRole(
  roleArn: string,
  externalId: string,
  region = 'us-east-1'
): Promise<Credentials> {
  const sts = new STSClient({ region });
  const resp = await sts.send(
    new AssumeRoleCommand({
      RoleArn: roleArn,
      RoleSessionName: `CloudShieldSession-${Date.now()}`,
      ExternalId: externalId,
      DurationSeconds: 900,
    })
  );

  if (
    !resp.Credentials?.AccessKeyId ||
    !resp.Credentials?.SecretAccessKey ||
    !resp.Credentials?.SessionToken
  ) {
    throw new Error('AWS STS did not return temporary session credentials.');
  }

  return resp.Credentials;
}

export interface DiscoveredAwsResource {
  resourceIdentifier: string;
  resourceName: string;
  resourceType: string;
  awsService: string;
  region: string;
  tags: Record<string, string>;
  criticality: string;
  lifecycleStatus: string;
  estimatedMonthlyCost: number;
  cpuUtilization: number;
}

export interface DiscoveredCostEntry {
  awsService: string;
  usageDate: string;
  actualCost: number;
  currency: string;
}

export async function fetchLiveAwsDiscovery(
  roleArn: string,
  externalId: string,
  region = 'us-east-1'
): Promise<{
  discoveredResources: DiscoveredAwsResource[];
  costEntries: DiscoveredCostEntry[];
  dataFreshnessNote: string;
}> {
  const creds = await assumeCrossAccountRole(roleArn, externalId, region);
  const credentials = {
    accessKeyId: creds.AccessKeyId!,
    secretAccessKey: creds.SecretAccessKey!,
    sessionToken: creds.SessionToken!,
  };

  const ec2 = new EC2Client({ region, credentials });
  const cw = new CloudWatchClient({ region, credentials });
  const ce = new CostExplorerClient({ region: 'us-east-1', credentials });

  const discoveredResources: DiscoveredAwsResource[] = [];

  const instancesResp = await ec2.send(new DescribeInstancesCommand({}));
  for (const resv of instancesResp.Reservations ?? []) {
    for (const inst of resv.Instances ?? []) {
      if (!inst.InstanceId) continue;
      const tags: Record<string, string> = {};
      for (const t of inst.Tags ?? []) {
        if (t.Key) tags[t.Key] = t.Value ?? '';
      }

      let cpuAvg = 0;
      try {
        const end = new Date();
        const start = new Date(end.getTime() - 24 * 60 * 60 * 1000);
        const metrics = await cw.send(
          new GetMetricStatisticsCommand({
            Namespace: 'AWS/EC2',
            MetricName: 'CPUUtilization',
            Dimensions: [{ Name: 'InstanceId', Value: inst.InstanceId }],
            StartTime: start,
            EndTime: end,
            Period: 3600,
            Statistics: ['Average'],
          })
        );
        const pts = metrics.Datapoints ?? [];
        if (pts.length > 0) {
          cpuAvg =
            Math.round(
              (pts.reduce((sum, dp) => sum + (dp.Average ?? 0), 0) / pts.length) * 10
            ) / 10;
        }
      } catch {
        cpuAvg = 0;
      }

      const envTag = (tags['Environment'] || '').toLowerCase();
      const resourceType = envTag.includes('prod')
        ? 'EC2_PROD'
        : envTag.includes('stag')
          ? 'EC2_STAGING'
          : 'EC2_NON_PROD';

      discoveredResources.push({
        resourceIdentifier: inst.InstanceId,
        resourceName: tags['Name'] || inst.InstanceId,
        resourceType,
        awsService: 'Amazon EC2',
        region,
        tags,
        criticality: envTag.includes('prod') ? 'production-critical' : 'medium',
        lifecycleStatus: inst.State?.Name || 'running',
        estimatedMonthlyCost: 24.5,
        cpuUtilization: cpuAvg,
      });
    }
  }

  const volumesResp = await ec2.send(new DescribeVolumesCommand({}));
  for (const vol of volumesResp.Volumes ?? []) {
    if (!vol.VolumeId) continue;
    const tags: Record<string, string> = {};
    for (const t of vol.Tags ?? []) {
      if (t.Key) tags[t.Key] = t.Value ?? '';
    }
    const attached = (vol.Attachments?.length ?? 0) > 0;
    const sizeGb = vol.Size ?? 20;

    discoveredResources.push({
      resourceIdentifier: vol.VolumeId,
      resourceName: tags['Name'] || vol.VolumeId,
      resourceType: 'EBS_VOLUME',
      awsService: 'EBS',
      region,
      tags,
      criticality: attached ? 'medium' : 'low',
      lifecycleStatus: attached ? 'running' : 'unattached',
      estimatedMonthlyCost: Math.round(sizeGb * 0.08 * 100) / 100,
      cpuUtilization: 0,
    });
  }

  const endDate = new Date();
  const startDate = new Date(endDate.getTime() - 14 * 24 * 60 * 60 * 1000);
  const costEntries: DiscoveredCostEntry[] = [];

  try {
    const costResp = await ce.send(
      new GetCostAndUsageCommand({
        TimePeriod: {
          Start: startDate.toISOString().slice(0, 10),
          End: endDate.toISOString().slice(0, 10),
        },
        Granularity: 'DAILY',
        Metrics: ['UnblendedCost'],
        GroupBy: [{ Type: 'DIMENSION', Key: 'SERVICE' }],
      })
    );

    for (const day of costResp.ResultsByTime ?? []) {
      const usageDate = day.TimePeriod?.Start ?? startDate.toISOString().slice(0, 10);
      for (const grp of day.Groups ?? []) {
        const serviceName = grp.Keys?.[0] || 'AWS Service';
        const amt = Number(grp.Metrics?.UnblendedCost?.Amount ?? 0);
        const unit = grp.Metrics?.UnblendedCost?.Unit || 'USD';
        if (amt > 0) {
          costEntries.push({
            awsService: serviceName,
            usageDate,
            actualCost: Math.round(amt * 100) / 100,
            currency: unit,
          });
        }
      }
    }
  } catch (err) {
    console.warn('AWS Cost Explorer sync partial warning:', err);
  }

  return {
    discoveredResources,
    costEntries,
    dataFreshnessNote:
      'Synced via temporary STS AssumeRole session. AWS Cost Explorer reflects up to 24h billing latency.',
  };
}

export async function executeEc2LifecycleAction(input: {
  roleArn: string;
  externalId: string;
  region: string;
  instanceIds: string[];
  action: 'stop' | 'start';
}): Promise<{ confirmed: boolean; detail: string }> {
  const creds = await assumeCrossAccountRole(input.roleArn, input.externalId, input.region);
  const ec2 = new EC2Client({
    region: input.region,
    credentials: {
      accessKeyId: creds.AccessKeyId!,
      secretAccessKey: creds.SecretAccessKey!,
      sessionToken: creds.SessionToken!,
    },
  });

  if (input.action === 'stop') {
    await ec2.send(new StopInstancesCommand({ InstanceIds: input.instanceIds }));
    return {
      confirmed: true,
      detail: `AWS EC2 StopInstances confirmed for ${input.instanceIds.join(', ')}.`,
    };
  }

  await ec2.send(new StartInstancesCommand({ InstanceIds: input.instanceIds }));
  return {
    confirmed: true,
    detail: `AWS EC2 StartInstances confirmed for ${input.instanceIds.join(', ')}.`,
  };
}
