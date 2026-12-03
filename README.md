# CloudShield AI

**Monitor Every Project. Predict Every Expense. Optimise Every Resource. Protect Your Infrastructure.**

CloudShield AI is a full-stack AI-powered cloud financial intelligence and project continuity platform built for monitoring AWS expenditure at an individual project level, predicting budget overruns, identifying forgotten resources, providing project-isolated Gemini AI advisors, enforcing deterministic budget protection policies, and managing controlled service restoration.

---

## Key Capabilities

1. **Interactive 3D Cloud Command Centre** — Built with Three.js (`CloudCommandScene`), featuring an orbital floating cloud core, status-colored hexagonal project platforms (`Blue` healthy, `Cyan` selected, `Amber` warning, `Red` critical, `Violet` protected), animated conduit data packets, smooth camera focus damping, collapsible controls, and an automatic 2D CSS fallback when WebGL is unavailable.
2. **Project-Wise Financial Intelligence** — Allocate monthly budgets per project, visualize daily spend curves and AWS service breakdowns (Recharts), track month-end burn forecasts, monitor unallocated/untagged spend, and maintain an auditable budget revision ledger.
3. **Deterministic Budget Guard & Protected Mode** — Escalates alerts at `75%`, `90%`, `100%`, `120%`, and `130%`. Supports `MONITOR`, `ASSISTED` (default), and `AUTONOMOUS` modes. Strictly safeguards databases (RDS/Aurora/DynamoDB), persistent storage (EBS/S3/EFS), shared resources, and `production-critical` workloads from automated stops.
4. **Controlled Service Restoration** — Estimates restart cost and projected month-end spend both with and without open optimizations, offers Gemini restoration guidance, supports restoring within the existing budget or approving a budget revision / temporary exception, and restores resources in dependency order.
5. **Project-Isolated Gemini AI Assistants & Optimization** — Server-side `@google/genai` integration delivering dedicated, PostgreSQL-persisted chat assistants scoped strictly to each project, plus structured 7-field optimization recommendations anchored to deterministic savings bounds.
6. **Cross-Account AWS IAM Integration** — Uses AWS SDK v3 (`STS AssumeRole` + External ID, Cost Explorer, EC2, CloudWatch) with copy-ready least-privilege Trust, Read-Only, and Scoped Protection JSON templates. Permanent IAM access keys are never requested or stored.
7. **Cross-Project Blast-Radius Analysis** — Interactive SVG dependency graph differentiating verified vs inferred links, simulating budget crisis blast radius, and surfacing shared-resource isolation recommendations.
8. **Strict Demo vs Live AWS Separation** — Isolated Demo Mode workspace (`EcoTrack`, `Project Alpha` in Protected Mode, `Project Beta`, `Project Gamma`) explicitly labelled as `DEMO DATA` and never mixed with connected AWS billing records.

---

## Architecture & Stack

- **Frontend**: React 19, Vite, Tailwind CSS v4, Motion, Three.js, Recharts, Lucide React, React Router
- **Backend**: Node.js, Express, Zod validation, Helmet, Express Rate Limit, bcryptjs, JWT Bearer authentication (kept strictly in browser memory)
- **Database**: PostgreSQL via `pg` + Drizzle ORM (16 normalized tables: `users`, `aws_connections`, `aws_sync_history`, `projects`, `project_resources`, `cost_records`, `budget_history`, `budget_alerts`, `optimization_findings`, `protection_policies`, `resource_actions`, `ai_conversations`, `ai_messages`, `notifications`, `notification_preferences`, `audit_logs`). Configured for hosted Cloud SQL PostgreSQL and portable to Neon Serverless PostgreSQL or any standard PostgreSQL instance.
- **AI**: Google Gemini API (`@google/genai`) executed strictly on the backend.
- **AWS**: `@aws-sdk/client-sts`, `@aws-sdk/client-cost-explorer`, `@aws-sdk/client-ec2`, `@aws-sdk/client-cloudwatch`.

---

## Environment Variables

See `.env.example` for placeholders. Never commit secrets:

- `GEMINI_API_KEY` — Server-side Google Gemini API key (injected via environment secrets)
- `APP_URL` — Public application origin used for CORS scoping
- `AWS_REGION` — Default AWS region (`us-east-1`)
- `AWS_DEMO_MODE` — Enables isolated demo seeding (`true` / `false`)
- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` — PostgreSQL connection credentials

---

## Scripts

```bash
# Start full-stack dev server (Express API + Vite SPA on port 3000)
npm run dev

# Run deterministic budget engine & protection guardrail unit tests
npm test

# Type-check codebase
npm run lint

# Build production frontend bundle
npm run build
```

---

## Security Safeguards

- Authentication tokens are held exclusively in client memory—never written to `localStorage` or `sessionStorage`.
- All SQL operations use parameterized Drizzle ORM queries and enforce project ownership per authenticated user.
- AWS integration requires short-lived `STS AssumeRole` sessions with an External ID instead of permanent access keys.
- All Gemini API requests run server-side; API keys are never bundled into frontend code.
