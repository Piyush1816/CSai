import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db/index.ts';
import { auditLogs } from '../../db/schema.ts';
import { createUserRecord, findUserByEmail } from '../../db/users.ts';
import { requireAuth, signJwtToken, type AuthRequest } from '../middleware/auth.ts';
import { ensureDemoWorkspaceForUser } from '../services/demoSeed.ts';

const router = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(80),
  email: z.string().trim().email('Please provide a valid email address.').max(160),
  password: z.string().min(8, 'Password must be at least 8 characters long.').max(128),
  includeDemoData: z.boolean().optional().default(true),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address.'),
  password: z.string().min(1, 'Password is required.'),
});

router.post('/register', async (req, res) => {
  try {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
    }

    const existing = await findUserByEmail(parsed.data.email);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const created = await createUserRecord({
      name: parsed.data.name,
      email: parsed.data.email,
      passwordHash,
      role: 'user',
    });

    if (parsed.data.includeDemoData) {
      try {
        await ensureDemoWorkspaceForUser(created.id, created.name);
      } catch (seedErr) {
        console.warn('Demo workspace seeding skipped during registration:', seedErr);
      }
    }

    await db.insert(auditLogs).values({
      userId: created.id,
      projectId: null,
      action: 'USER_REGISTERED',
      details: { email: created.email, includeDemoData: parsed.data.includeDemoData },
    });

    const authUser = {
      id: created.id,
      uid: created.uid,
      name: created.name,
      email: created.email,
      role: created.role,
    };
    const token = signJwtToken(authUser);

    return res.status(201).json({ token, user: authUser });
  } catch (error) {
    console.error('Registration failed:', error);
    return res.status(500).json({ error: 'Unable to create account right now.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res
        .status(400)
        .json({ error: parsed.error.issues[0]?.message || 'Invalid login credentials.' });
    }

    const existing = await findUserByEmail(parsed.data.email);
    if (!existing || !existing.passwordHash) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const valid = await bcrypt.compare(parsed.data.password, existing.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    await db.insert(auditLogs).values({
      userId: existing.id,
      projectId: null,
      action: 'USER_LOGIN',
      details: { email: existing.email },
    });

    const authUser = {
      id: existing.id,
      uid: existing.uid,
      name: existing.name,
      email: existing.email,
      role: existing.role,
    };
    const token = signJwtToken(authUser);

    return res.status(200).json({ token, user: authUser });
  } catch (error) {
    console.error('Login failed:', error);
    return res.status(500).json({ error: 'Unable to sign in right now.' });
  }
});

router.post('/demo', async (_req, res) => {
  try {
    const demoEmail = 'demo@cloudshield.ai';
    let demoUser = await findUserByEmail(demoEmail);

    if (!demoUser) {
      const randomPass = crypto.randomBytes(24).toString('hex');
      const passwordHash = await bcrypt.hash(randomPass, 10);
      demoUser = await createUserRecord({
        name: 'CloudShield Demo Operator',
        email: demoEmail,
        passwordHash,
        role: 'demo',
      });
    }

    await ensureDemoWorkspaceForUser(demoUser.id, demoUser.name);

    const authUser = {
      id: demoUser.id,
      uid: demoUser.uid,
      name: demoUser.name,
      email: demoUser.email,
      role: demoUser.role,
    };
    const token = signJwtToken(authUser);

    return res.status(200).json({
      token,
      user: authUser,
      isDemoSession: true,
    });
  } catch (error) {
    console.error('Demo session creation failed:', error);
    return res.status(500).json({ error: 'Unable to initialize isolated demo workspace.' });
  }
});

router.get('/me', requireAuth, (req: AuthRequest, res) => {
  return res.status(200).json({ user: req.user });
});

export default router;
