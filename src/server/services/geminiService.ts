import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const MODEL_CANDIDATES = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'] as const;
const GEMINI_TIMEOUT_MS = 38000;

// Track models that have hit their daily free-tier quota so subsequent calls route directly to an available model
const dailyQuotaExhaustedUntil = new Map<string, number>();

function getOrderedModels(): string[] {
  const now = Date.now();
  const available: string[] = [];
  const exhausted: string[] = [];
  for (const model of MODEL_CANDIDATES) {
    const blockedUntil = dailyQuotaExhaustedUntil.get(model) ?? 0;
    if (blockedUntil > now) {
      exhausted.push(model);
    } else {
      available.push(model);
    }
  }
  return [...available, ...exhausted];
}

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)} seconds.`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isTransientHighDemandError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  return /503|UNAVAILABLE|high demand|overloaded|500|INTERNAL|502|504|ECONNRESET|ETIMEDOUT|fetch failed/i.test(
    msg
  );
}

function isQuotaOrRateLimitError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error || '');
  return /429|RESOURCE_EXHAUSTED|Quota exceeded|rate limit/i.test(msg);
}

export interface ProjectAIContext {
  projectId: number;
  projectName: string;
  description: string;
  environment: string;
  criticality: string;
  status: string;
  isDemo: boolean;
  currency: string;
  monthlyBudget: number;
  actualSpend: number;
  remainingBudget: number;
  percentageConsumed: number;
  dailyAverage: number;
  forecastMonthlySpend: number;
  estimatedExhaustionDate: string | null;
  protectionMode: string;
  protectionThreshold: number;
  serviceBreakdown: Array<{ service: string; actualCost: number }>;
  resources: Array<{
    resourceIdentifier: string;
    resourceName: string;
    resourceType: string;
    awsService: string;
    region: string;
    criticality: string;
    lifecycleStatus: string;
    estimatedMonthlyCost: number;
    cpuUtilization: number;
    isShared: boolean;
  }>;
  findings: Array<{
    resourceIdentifier: string;
    findingType: string;
    problem: string;
    estimatedSavings: number;
    status: string;
  }>;
  recentActions: Array<{
    resourceIdentifier: string;
    actionType: string;
    executionStatus: string;
    reason: string;
    createdAt: string;
  }>;
  budgetRevisions: Array<{
    oldBudget: number;
    newBudget: number;
    reason: string;
    createdAt: string;
  }>;
}

export interface NormalizedChatTurn {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

/**
 * Normalizes persisted conversation history + the new user message into a strictly
 * valid Gemini multi-turn contents array:
 * - Filters out empty messages
 * - Trims to recent history while ensuring the first turn is always 'user'
 * - Merges consecutive turns with the same role so roles strictly alternate user -> model -> ... -> user
 */
export function buildNormalizedConversationContents(
  history: Array<{ sender: string; message: string }>,
  userMessage: string
): NormalizedChatTurn[] {
  const cleanUserMessage = userMessage.trim();
  if (!cleanUserMessage) {
    throw new Error('Message cannot be empty.');
  }

  const rawTurns: Array<{ role: 'user' | 'model'; text: string }> = [];
  for (const item of history) {
    const text = (item?.message ?? '').trim();
    if (!text) continue;
    const role: 'user' | 'model' = item.sender === 'user' ? 'user' : 'model';
    rawTurns.push({ role, text });
  }

  // Keep up to the last 16 history messages
  const recentTurns = rawTurns.slice(-16);

  // Merge consecutive identical roles
  const mergedTurns: Array<{ role: 'user' | 'model'; text: string }> = [];
  for (const turn of recentTurns) {
    const prev = mergedTurns[mergedTurns.length - 1];
    if (prev && prev.role === turn.role) {
      prev.text = `${prev.text}\n\n${turn.text}`;
    } else {
      mergedTurns.push({ role: turn.role, text: turn.text });
    }
  }

  // Drop any leading 'model' turns so the conversation always begins with 'user'
  while (mergedTurns.length > 0 && mergedTurns[0].role !== 'user') {
    mergedTurns.shift();
  }

  // Append the new user turn, merging if the trailing history turn was also 'user'
  const lastTurn = mergedTurns[mergedTurns.length - 1];
  if (lastTurn && lastTurn.role === 'user') {
    lastTurn.text = `${lastTurn.text}\n\n${cleanUserMessage}`;
  } else {
    mergedTurns.push({ role: 'user', text: cleanUserMessage });
  }

  return mergedTurns.map((t) => ({
    role: t.role,
    parts: [{ text: t.text }],
  }));
}

export function formatGeminiErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error || 'Gemini AI service error');
  if (raw.includes('GEMINI_API_KEY is not configured')) {
    return raw;
  }
  if (/API_KEY_INVALID|PERMISSION_DENIED|403/i.test(raw)) {
    return 'Gemini API key was rejected (permission denied or invalid key). Please verify GEMINI_API_KEY in Settings > Secrets.';
  }
  if (/RESOURCE_EXHAUSTED|429|quota|rate limit/i.test(raw)) {
    return 'Gemini API quota or rate limit reached (429). Please wait a moment or select a billing-enabled API key in Settings > Secrets.';
  }
  if (/503|UNAVAILABLE|high demand/i.test(raw)) {
    return 'Gemini API is experiencing a temporary high-demand spike (503). Please send your message again in a few seconds.';
  }
  if (/timed out/i.test(raw)) {
    return raw;
  }
  return `Gemini Assistant Error: ${raw}`;
}

async function generateTextWithFailover(
  ai: GoogleGenAI,
  contents: NormalizedChatTurn[] | string,
  systemInstruction: string
): Promise<{ text: string; model: string }> {
  const models = getOrderedModels();
  const delays = [700, 1400, 2400, 3800];
  let lastError: unknown;

  for (const modelName of models) {
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model: modelName,
            contents,
            config: {
              systemInstruction,
              ...(modelName === 'gemini-4-hydrogen'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
            },
          }),
          GEMINI_TIMEOUT_MS,
          `Gemini request (${modelName})`
        );

        const text = response.text?.trim();
        if (!text) {
          throw new Error('Gemini returned an empty response for this query.');
        }
        return { text, model: modelName };
      } catch (err: unknown) {
        lastError = err;
        const msg = err instanceof Error ? err.message : String(err || '');

        // If this specific model hit its daily free-tier quota, mark it and immediately fail over to the next model
        if (isQuotaOrRateLimitError(err)) {
          if (/PerDay|requests per day/i.test(msg)) {
            dailyQuotaExhaustedUntil.set(modelName, Date.now() + 30 * 60 * 1000);
            break;
          }
          // Per-minute RPM limit: wait briefly or fail over to next candidate model
          if (attempt === 0 && models.length > 1) {
            break;
          }
          if (attempt < delays.length) {
            await sleep(delays[attempt]);
            continue;
          }
          break;
        }

        if (isTransientHighDemandError(err)) {
          if (attempt < delays.length) {
            await sleep(delays[attempt]);
            continue;
          }
          break;
        }

        // Non-retryable error on this call
        break;
      }
    }
  }

  throw lastError;
}

export async function chatWithProjectAssistant(
  context: ProjectAIContext,
  history: Array<{ sender: string; message: string }>,
  userMessage: string
): Promise<{ reply: string; model: string }> {
  const ai = getGeminiClient();

  const systemInstruction = `You are the dedicated CloudShield AI Financial & Infrastructure Assistant exclusively scoped to project "${context.projectName}" (ID: ${context.projectId}).
STRICT SAFETY & ISOLATION RULES:
1. You ONLY have access to "${context.projectName}". Never speculate about or claim access to other projects.
2. NEVER invent AWS prices, billing figures, or utilization numbers. Cite ONLY the verified deterministic metrics provided in the JSON context below.
3. NEVER claim that you have executed or will execute destructive AWS operations. CloudShield AI enforces policy approvals outside the LLM.
4. Clearly distinguish between ACTUAL EXPENDITURE ($${context.actualSpend}) and FORECAST EXPENDITURE ($${context.forecastMonthlySpend}), and note if this is a DEMO workspace (${context.isDemo ? 'YES - DEMO DATA' : 'NO - CONNECTED WORKSPACE'}).
5. Keep answers structured, concise (under 240 words), quantitative, and actionable for cloud engineers.

VERIFIED PROJECT CONTEXT (JSON):
${JSON.stringify(context, null, 2)}`;

  const conversationContents = buildNormalizedConversationContents(history, userMessage);

  try {
    const { text, model } = await generateTextWithFailover(
      ai,
      conversationContents,
      systemInstruction
    );
    return { reply: text, model };
  } catch (primaryError: unknown) {
    const errMsg = primaryError instanceof Error ? primaryError.message : String(primaryError);
    const isFatalAuth = /GEMINI_API_KEY is not configured|API_KEY_INVALID|PERMISSION_DENIED/i.test(
      errMsg
    );

    if (isFatalAuth || history.length === 0) {
      throw new Error(formatGeminiErrorMessage(primaryError));
    }

    const transcript = history
      .slice(-12)
      .filter((m) => m.message?.trim())
      .map((m) => `${m.sender === 'user' ? 'Operator' : 'CloudShield Assistant'}: ${m.message.trim()}`)
      .join('\n\n');

    const fallbackPrompt = `PREVIOUS CONVERSATION HISTORY FOR PROJECT "${context.projectName}":
${transcript}

CURRENT OPERATOR MESSAGE:
${userMessage.trim()}

Respond directly to the CURRENT OPERATOR MESSAGE using the verified project context and conversation history above.`;

    try {
      const { text, model } = await generateTextWithFailover(ai, fallbackPrompt, systemInstruction);
      return { reply: text, model };
    } catch (retryError: unknown) {
      throw new Error(formatGeminiErrorMessage(retryError));
    }
  }
}

export interface StructuredOptimizationRecommendation {
  resourceIdentifier: string;
  findingType: string;
  problem: string;
  evidence: string;
  recommendation: string;
  estimatedSavings: number;
  implementationSteps: string[];
  potentialRisks: string;
  riskLevel: 'low' | 'medium' | 'high';
  approvalRequired: boolean;
}

export async function generateGeminiOptimizations(
  context: ProjectAIContext,
  deterministicCandidates: Array<{
    resourceIdentifier: string;
    resourceType: string;
    findingType: string;
    estimatedMonthlyCost: number;
    estimatedSavings: number;
    evidence: string;
  }>
): Promise<StructuredOptimizationRecommendation[]> {
  const ai = getGeminiClient();

  const prompt = `Analyse the verified infrastructure context for project "${context.projectName}" and produce 2 to 4 structured cloud cost optimisation recommendations.
RULES:
- Use ONLY real resourceIdentifier values from the project context.
- For estimatedSavings, stay strictly anchored to the deterministic monthly cost/savings bounds provided.
- Never recommend deleting production-critical databases or shared infrastructure without explicit safeguards.

PROJECT CONTEXT:
${JSON.stringify(
  {
    projectName: context.projectName,
    monthlyBudget: context.monthlyBudget,
    actualSpend: context.actualSpend,
    forecastMonthlySpend: context.forecastMonthlySpend,
    resources: context.resources,
    deterministicCandidates,
  },
  null,
  2
)}`;

  let responseText = '[]';
  const models = getOrderedModels();
  const delays = [700, 1500, 2600];
  let lastError: unknown;
  let succeeded = false;

  for (const modelName of models) {
    if (succeeded) break;
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model: modelName,
            contents: prompt,
            config: {
              systemInstruction:
                'You are a FinOps cloud architect generating deterministic, evidence-backed AWS cost optimization recommendations.',
              ...(modelName === 'gemini-4-hydrogen'
                ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
                : {}),
              responseMimeType: 'application/json',
              responseSchema: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    resourceIdentifier: { type: Type.STRING },
                    findingType: { type: Type.STRING },
                    problem: { type: Type.STRING },
                    evidence: { type: Type.STRING },
                    recommendation: { type: Type.STRING },
                    estimatedSavings: { type: Type.NUMBER },
                    implementationSteps: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    potentialRisks: { type: Type.STRING },
                    riskLevel: { type: Type.STRING },
                    approvalRequired: { type: Type.BOOLEAN },
                  },
                },
              },
            },
          }),
          GEMINI_TIMEOUT_MS,
          `Gemini optimization analysis (${modelName})`
        );
        responseText = (response.text ?? '[]').trim();
        lastError = null;
        succeeded = true;
        break;
      } catch (err: unknown) {
        lastError = err;
        if (isQuotaOrRateLimitError(err)) {
          break;
        }
        if (attempt < delays.length && isTransientHighDemandError(err)) {
          await sleep(delays[attempt]);
          continue;
        }
        break;
      }
    }
  }

  if (!succeeded && lastError) {
    throw new Error(formatGeminiErrorMessage(lastError));
  }

  const parsed = JSON.parse(responseText) as StructuredOptimizationRecommendation[];
  const costMap = new Map(
    context.resources.map((r) => [r.resourceIdentifier, r.estimatedMonthlyCost])
  );

  return parsed
    .filter((item) => item && item.resourceIdentifier && item.problem && item.recommendation)
    .map((item) => {
      const maxCost = costMap.get(item.resourceIdentifier) ?? context.monthlyBudget;
      const boundedSavings = Math.max(0, Math.min(Number(item.estimatedSavings) || 0, maxCost));
      const risk =
        item.riskLevel === 'high' || item.riskLevel === 'medium' ? item.riskLevel : 'low';
      return {
        resourceIdentifier: item.resourceIdentifier,
        findingType: item.findingType || 'AI_OPTIMIZATION',
        problem: item.problem,
        evidence: item.evidence || 'Based on verified project resource telemetry.',
        recommendation: item.recommendation,
        estimatedSavings: Math.round(boundedSavings * 100) / 100,
        implementationSteps: Array.isArray(item.implementationSteps)
          ? item.implementationSteps.slice(0, 5)
          : ['Review resource metrics', 'Apply right-sizing change in AWS Console'],
        potentialRisks: item.potentialRisks || 'Minimal impact when executed during maintenance window.',
        riskLevel: risk,
        approvalRequired: item.approvalRequired !== false,
      };
    });
}

export async function generateRestorationGuidance(
  context: ProjectAIContext,
  estimate: {
    originalBudget: number;
    currentActualSpend: number;
    estimatedRestartMonthlyCost: number;
    projectedMonthlyWithRestart: number;
    potentialOptimizationSavings: number;
    projectedMonthlyAfterOptimization: number;
    canFitExistingBudgetWithOptimization: boolean;
    recommendedBudget: number;
  }
): Promise<string> {
  const ai = getGeminiClient();
  const prompt = `Provide a concise restoration advisory (max 150 words) for project "${context.projectName}".
Restoration metrics: ${JSON.stringify(estimate)}.
Stopped resources: ${JSON.stringify(context.resources.filter((r) => r.lifecycleStatus === 'stopped'))}.
Explain whether the team should apply optimizations to stay within the existing $${estimate.originalBudget} budget or approve a revised $${estimate.recommendedBudget} budget, and note dependency-ordered restart safety.`;

  const { text } = await generateTextWithFailover(
    ai,
    prompt,
    'You are a FinOps recovery advisor. Use only the provided figures and never claim AWS account suspension can be reversed automatically.'
  );

  return (
    text ||
    'Review the deterministic restoration cost estimate and confirm optimization steps before approving restart.'
  );
}
