import bcrypt from 'bcryptjs';
import cors from 'cors';
import 'dotenv/config';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { createHmac, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import twilio from 'twilio';
import { z } from 'zod';
import {
  AgentNote,
  AgentShift,
  BannedCustomer,
  CallLog,
  CannedResponse,
  Conversation,
  Counter,
  Message,
  Queue,
  User,
  UserSettings,
  WhatsAppTemplate,
} from './models.js';

const app = express();
const port = Number(process.env.PORT || 4000);
const jwtSecret = process.env.JWT_SECRET;
const publicUrl = process.env.PUBLIC_URL?.replace(/\/$/, '');
const allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean);
const agentEmails = new Set((process.env.AGENT_EMAILS || '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean));
const supervisorEmails = new Set((process.env.SUPERVISOR_EMAILS || '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean));

const uploadsDir = path.resolve('uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is required');
if (!jwtSecret || jwtSecret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
if (process.env.NODE_ENV === 'production' && !publicUrl?.startsWith('https://')) {
  throw new Error('PUBLIC_URL must use HTTPS in production');
}

app.disable('x-powered-by');
app.set('trust proxy', process.env.TRUST_PROXY === 'true' ? 1 : false);
app.use((req, res, next) => {
  if (req.headers['access-control-request-private-network']) {
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
  }
  next();
});
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(cors({
  origin(origin, callback) {
    const isLocalDevelopmentOrigin = process.env.NODE_ENV !== 'production'
      && /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(origin || '');
    if (!origin || allowedOrigins.includes(origin) || isLocalDevelopmentOrigin) return callback(null, true);
    return callback(new Error('Origin is not allowed'));
  },
}));
app.use('/uploads', express.static(uploadsDir));
app.use(express.json({
  limit: '25mb',
  verify(req, _res, buffer) {
    req.rawBody = Buffer.from(buffer);
  },
}));
app.use(express.urlencoded({ extended: false, limit: '16kb' }));

const authLimiter = rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false });
const callLimiter = rateLimit({ windowMs: 60_000, limit: 5, standardHeaders: 'draft-8', legacyHeaders: false });
const asyncRoute = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success) {
    const error = new Error(result.error.issues[0]?.message || 'Invalid request');
    error.status = 400;
    throw error;
  }
  return result.data;
}

async function nextAgentId() {
  const existing = await Counter.findById('agentId').lean();
  if (!existing) {
    // Seed counter from highest existing numeric agentId (minimum 1000 so first assigned is 1001)
    const usersWithId = await User.find({ agentId: { $regex: /^\d+$/ } }).select('agentId').lean();
    const maxExisting = usersWithId.reduce((max, u) => Math.max(max, Number(u.agentId) || 0), 1000);
    await Counter.updateOne(
      { _id: 'agentId' },
      { $setOnInsert: { seq: maxExisting } },
      { upsert: true },
    );
  }
  const updated = await Counter.findOneAndUpdate(
    { _id: 'agentId' },
    { $inc: { seq: 1 } },
    { new: true, upsert: true },
  );
  return String(updated.seq);
}

async function ensureAgentId(userDoc) {
  if (userDoc.agentId) return userDoc.agentId;
  const generated = await nextAgentId();
  userDoc.agentId = generated;
  await userDoc.save();
  return generated;
}

async function ensureAgentIdById(userId) {
  const user = await User.findById(userId).select('agentId');
  if (!user) return null;
  if (user.agentId) return user.agentId;
  return ensureAgentId(user);
}

async function nextTicketId() {
  const existing = await Counter.findById('ticketId').lean();
  if (!existing) {
    const highest = await Conversation.findOne({ ticketId: { $type: 'number' } }).sort({ ticketId: -1 }).select('ticketId').lean();
    await Counter.updateOne(
      { _id: 'ticketId' },
      { $setOnInsert: { seq: highest?.ticketId || 0 } },
      { upsert: true },
    );
  }
  const updated = await Counter.findOneAndUpdate(
    { _id: 'ticketId' },
    { $inc: { seq: 1 } },
    { new: true, upsert: true },
  );
  return Number(updated.seq);
}

async function logSystemEvent(conversationId, text) {
  return Message.create({
    conversationId,
    senderId: null,
    senderName: 'System',
    direction: 'system',
    isPrivate: false,
    text: String(text).slice(0, 4000),
  });
}

function issueSession(user) {
  return jwt.sign({ sub: user.id }, jwtSecret, { expiresIn: '1h', issuer: 'relay-api', audience: 'relay-app' });
}

function requireAuth(req, res, next) {
  const authorization = req.get('authorization') || '';
  const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    const claims = jwt.verify(token, jwtSecret, { issuer: 'relay-api', audience: 'relay-app' });
    req.userId = claims.sub;
    return next();
  } catch {
    return res.status(401).json({ error: 'Session expired or invalid' });
  }
}

async function requireSupervisor(req, res, next) {
  try {
    const user = await User.findById(req.userId).select('displayName email role').lean();
    if (!user || user.role !== 'supervisor') {
      return res.status(403).json({ error: 'Supervisor access required' });
    }
    req.supervisor = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireTwilioConfig() {
  const names = [
    'TWILIO_ACCOUNT_SID', 'TWILIO_API_KEY_SID', 'TWILIO_API_KEY_SECRET',
    'TWILIO_AUTH_TOKEN', 'TWILIO_TWIML_APP_SID', 'TWILIO_CALLER_ID', 'PUBLIC_URL',
  ];
  const unconfigured = names.filter((name) => {
    const value = process.env[name]?.trim() || '';
    return !value || /replace-with|x{4,}|example|placeholder/i.test(value)
      || (name === 'TWILIO_CALLER_ID' && value === '+10000000000');
  });
  if (unconfigured.length) {
    const error = new Error(`Voice calling is not configured with real Twilio values: ${unconfigured.join(', ')}`);
    error.status = 503;
    throw error;
  }
}

function verifyTwilioRequest(req) {
  requireTwilioConfig();
  const signature = req.get('x-twilio-signature') || '';
  const url = `${publicUrl}${req.originalUrl}`;
  if (!twilio.validateRequest(process.env.TWILIO_AUTH_TOKEN, signature, url, req.body)) {
    const error = new Error('Invalid Twilio signature');
    error.status = 403;
    throw error;
  }
}

function verifyWhatsAppRequest(req) {
  const appSecret = process.env.META_APP_SECRET;
  if (!appSecret) {
    const error = new Error('WhatsApp webhook is not configured on the server');
    error.status = 503;
    throw error;
  }
  const signature = Buffer.from(req.get('x-hub-signature-256') || '');
  const expected = Buffer.from(`sha256=${createHmac('sha256', appSecret).update(req.rawBody || Buffer.alloc(0)).digest('hex')}`);
  if (signature.length !== expected.length || !timingSafeEqual(signature, expected)) {
    const error = new Error('Invalid WhatsApp webhook signature');
    error.status = 403;
    throw error;
  }
}

function getWhatsAppMessageText(message) {
  if (message.type === 'text') return String(message.text?.body || '').trim();
  if (message.type === 'button') return String(message.button?.text || message.button?.payload || 'Button reply');
  if (message.type === 'interactive') {
    return String(message.interactive?.button_reply?.title || message.interactive?.list_reply?.title || 'Interactive reply');
  }
  return `[${String(message.type || 'unsupported')} message received]`;
}

async function downloadWhatsAppMedia(mediaId, mimeType, filenameHint) {
  try {
    const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
    const apiVersion = process.env.WHATSAPP_GRAPH_API_VERSION || 'v23.0';
    if (!accessToken || !mediaId) return null;
    const metaRes = await fetch(`https://graph.facebook.com/${apiVersion}/${mediaId}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!metaRes.ok) return null;
    const metaData = await metaRes.json().catch(() => ({}));
    if (!metaData.url) return null;

    const mediaRes = await fetch(metaData.url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!mediaRes.ok) return null;
    const arrayBuffer = await mediaRes.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    let ext = '';
    if (filenameHint && path.extname(filenameHint)) {
      ext = path.extname(filenameHint);
    } else if (mimeType?.includes('jpeg') || mimeType?.includes('jpg')) ext = '.jpg';
    else if (mimeType?.includes('png')) ext = '.png';
    else if (mimeType?.includes('webp')) ext = '.webp';
    else if (mimeType?.includes('pdf')) ext = '.pdf';
    else if (mimeType?.includes('mp4')) ext = '.mp4';
    else if (mimeType?.includes('ogg') || mimeType?.includes('audio')) ext = '.ogg';

    const safeName = `wa_${mediaId}${ext}`;
    const filePath = path.join(uploadsDir, safeName);
    fs.writeFileSync(filePath, buffer);
    return {
      url: `/uploads/${safeName}`,
      fileName: filenameHint || safeName,
      fileType: mimeType || 'application/octet-stream',
      fileSize: buffer.length,
    };
  } catch (err) {
    console.error('Failed to download WhatsApp media:', err.message);
    return null;
  }
}

async function sendWhatsAppMessage(conversation, text, attachment) {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const apiVersion = process.env.WHATSAPP_GRAPH_API_VERSION || 'v23.0';
  const missing = [
    ['WHATSAPP_PHONE_NUMBER_ID', phoneNumberId],
    ['WHATSAPP_ACCESS_TOKEN', accessToken],
  ].filter(([, value]) => !value).map(([name]) => name);
  if (missing.length) {
    const error = new Error(`WhatsApp sending is not configured: ${missing.join(', ')}`);
    error.status = 503;
    throw error;
  }
  if (!conversation.lastInboundAt || Date.now() - conversation.lastInboundAt.getTime() >= 24 * 60 * 60 * 1000) {
    const error = new Error('The WhatsApp 24-hour reply window is closed; a template message is required.');
    error.status = 400;
    throw error;
  }

  let fullAttachmentUrl = attachment?.url;
  if (fullAttachmentUrl && !fullAttachmentUrl.startsWith('http://') && !fullAttachmentUrl.startsWith('https://')) {
    const base = publicUrl || `http://localhost:${port}`;
    fullAttachmentUrl = `${base}${fullAttachmentUrl.startsWith('/') ? '' : '/'}${fullAttachmentUrl}`;
  }

  let payload;
  if (attachment) {
    const mime = attachment.fileType || '';
    if (mime.startsWith('image/')) {
      payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: conversation.externalContact.id,
        type: 'image',
        image: {
          link: fullAttachmentUrl,
          ...(text ? { caption: text } : {}),
        },
      };
    } else if (mime.startsWith('video/')) {
      payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: conversation.externalContact.id,
        type: 'video',
        video: {
          link: fullAttachmentUrl,
          ...(text ? { caption: text } : {}),
        },
      };
    } else if (mime.startsWith('audio/')) {
      payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: conversation.externalContact.id,
        type: 'audio',
        audio: {
          link: fullAttachmentUrl,
        },
      };
    } else {
      payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: conversation.externalContact.id,
        type: 'document',
        document: {
          link: fullAttachmentUrl,
          filename: attachment.fileName || 'document',
          ...(text ? { caption: text } : {}),
        },
      };
    }
  } else {
    payload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: conversation.externalContact.id,
      type: 'text',
      text: { body: text },
    };
  }

  const response = await fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error?.message || `WhatsApp send failed (${response.status})`);
    error.status = 502;
    throw error;
  }
  return result.messages?.[0]?.id;
}

const sendWhatsAppText = (conversation, text) => sendWhatsAppMessage(conversation, text, null);

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.get('/webhooks/whatsapp', (req, res) => {
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN;
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (!verifyToken) return res.sendStatus(503);
  if (mode === 'subscribe' && token === verifyToken && typeof challenge === 'string') return res.status(200).send(challenge);
  return res.sendStatus(403);
});

app.post('/webhooks/whatsapp', asyncRoute(async (req, res) => {
  verifyWhatsAppRequest(req);
  const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];
  for (const entry of entries) {
    for (const change of Array.isArray(entry.changes) ? entry.changes : []) {
      if (change.field !== 'messages') continue;
      const value = change.value || {};
      const contacts = Array.isArray(value.contacts) ? value.contacts : [];
      for (const message of Array.isArray(value.messages) ? value.messages : []) {
        const externalId = String(message.from || '');
        const providerMessageId = String(message.id || '');
        if (!externalId || !providerMessageId) continue;

        let attachment = null;
        let text = getWhatsAppMessageText(message);

        if (message.type === 'image' && message.image) {
          text = message.image.caption || '[Photo]';
          attachment = await downloadWhatsAppMedia(message.image.id, message.image.mime_type, 'photo.jpg');
        } else if (message.type === 'document' && message.document) {
          text = message.document.caption || `[Document: ${message.document.filename || 'file'}]`;
          attachment = await downloadWhatsAppMedia(message.document.id, message.document.mime_type, message.document.filename);
        } else if ((message.type === 'audio' || message.type === 'voice') && (message.audio || message.voice)) {
          const audioObj = message.audio || message.voice;
          text = '';
          attachment = await downloadWhatsAppMedia(audioObj.id, audioObj.mime_type || 'audio/ogg', 'voice.ogg');
        } else if (message.type === 'video' && message.video) {
          text = message.video.caption || '[Video]';
          attachment = await downloadWhatsAppMedia(message.video.id, message.video.mime_type, 'video.mp4');
        }

        if (!text && !attachment) continue;

        const contact = contacts.find((candidate) => String(candidate.wa_id || '') === externalId);
        const contactName = String(contact?.profile?.name || externalId).slice(0, 80);
        const timestamp = Number(message.timestamp);
        const createdAt = Number.isFinite(timestamp) ? new Date(timestamp * 1000) : new Date();
        const participantKey = `whatsapp:${externalId}`;
        let conversation = await Conversation.findOne({ participantKey });
        const isNewConversation = !conversation;
        if (!conversation) {
          const ticketId = await nextTicketId();
          conversation = await Conversation.create({
            participantIds: [],
            participantKey,
            channel: 'whatsapp',
            externalContact: { id: externalId, displayName: contactName },
            ticketId,
            subject: (text || 'WhatsApp inquiry').slice(0, 80),
            status: 'waiting',
            assignedAgentId: null,
          });
          await logSystemEvent(conversation.id, `New WhatsApp inquiry received from ${contactName}`);
        } else {
          conversation.externalContact = { id: externalId, displayName: contactName };
          if (!conversation.ticketId) conversation.ticketId = await nextTicketId();
          if (conversation.status === 'closed') {
            conversation.status = 'waiting';
            conversation.assignedAgentId = null;
            await logSystemEvent(conversation.id, `Conversation reopened by incoming message from ${contactName}`);
          }
          await conversation.save();
        }
        const inserted = await Message.updateOne(
          { providerMessageId },
          {
            $setOnInsert: {
              conversationId: conversation.id,
              senderName: contactName,
              direction: 'inbound',
              providerMessageId,
              text: text.slice(0, 4000),
              attachment,
              createdAt,
              updatedAt: createdAt,
            },
          },
          { upsert: true },
        );
        if (inserted.upsertedCount) {
          let preview = text;
          if (attachment) {
            if (attachment.fileType?.startsWith('audio/')) preview = '🎙️ Voice note';
            else if (attachment.fileType?.startsWith('image/')) preview = '📷 Photo';
            else preview = `📎 ${attachment.fileName || 'Attachment'}`;
          }
          await Conversation.updateOne({ _id: conversation.id }, {
            $set: {
              lastMessageText: (preview || 'New message').slice(0, 4000),
              lastMessageAt: createdAt,
              lastInboundAt: createdAt,
              lastSenderId: null,
              lastSenderName: contactName,
              ...(isNewConversation && !conversation.subject ? { subject: (preview || 'WhatsApp inquiry').slice(0, 80) } : {}),
            },
          });
        }
      }
    }
  }
  return res.sendStatus(200);
}));

app.post('/auth/register', authLimiter, asyncRoute(async (req, res) => {
  const body = parse(z.object({
    displayName: z.string().trim().min(1).max(80),
    email: z.email().max(254),
    password: z.string().min(12).max(128),
  }).strict(), req.body);
  const email = body.email.toLowerCase();
  if (await User.exists({ email })) return res.status(409).json({ error: 'An account with that email already exists' });
  const assignedAgentId = await nextAgentId();
  const user = await User.create({
    displayName: body.displayName,
    email,
    passwordHash: await bcrypt.hash(body.password, 12),
    role: supervisorEmails.has(email) ? 'supervisor' : 'agent',
    agentId: assignedAgentId,
    presence: { online: false, lastSeenAt: null },
  });
  return res.status(201).json({
    user: { id: user.id, displayName: user.displayName, email: user.email, role: user.role, agentId: user.agentId },
  });
}));

async function completeUserLogin(user) {
  if (supervisorEmails.has(user.email.toLowerCase())) {
    user.role = 'supervisor';
  } else if (user.role !== 'supervisor') {
    user.role = 'agent';
  }
  if (!user.agentId) {
    user.agentId = await nextAgentId();
  }
  user.presence = { online: true, lastSeenAt: new Date() };
  await user.save();

  if (user.role === 'agent' || user.role === 'supervisor') {
    const previousShift = await AgentShift.findOne({ agentId: user._id, status: 'active' }).sort({ loginAt: -1 });
    if (previousShift) {
      const logoutAt = new Date();
      previousShift.logoutAt = logoutAt;
      previousShift.durationMinutes = Math.max(1, Math.round((logoutAt - previousShift.loginAt) / 60000));
      previousShift.status = 'completed';
      await previousShift.save();
    }
    await AgentShift.create({
      agentId: user._id,
      agentName: user.displayName,
      email: user.email,
      loginAt: new Date(),
      status: 'active',
    });
    console.log(`[MANAGER NOTIFICATION] Agent logged in: ${user.displayName} (ID: ${user.agentId}, ${user.email}) at ${new Date().toLocaleTimeString()}`);
  }

  return {
    token: issueSession(user),
    user: { id: user.id, displayName: user.displayName, email: user.email, role: user.role, agentId: user.agentId },
  };
}

app.post('/auth/login', authLimiter, asyncRoute(async (req, res) => {
  const body = parse(z.object({ email: z.email().max(254), password: z.string().min(1).max(128) }).strict(), req.body);
  const user = await User.findOne({ email: body.email.toLowerCase() }).select('+passwordHash');
  if (!user) {
    return res.status(401).json({ error: 'Email or password is incorrect' });
  }
  if (!user.passwordHash) {
    return res.status(401).json({ error: 'This account uses Google Sign-In. Click "Continue with Google".' });
  }
  if (!(await bcrypt.compare(body.password, user.passwordHash))) {
    return res.status(401).json({ error: 'Email or password is incorrect' });
  }
  return res.json(await completeUserLogin(user));
}));

app.get('/auth/config', (_req, res) => {
  return res.json({
    googleClientId: process.env.GOOGLE_CLIENT_ID?.trim() || '',
  });
});

app.post('/auth/google', authLimiter, asyncRoute(async (req, res) => {
  const body = parse(z.object({
    accessToken: z.string().min(10).max(4096).optional(),
    idToken: z.string().min(10).max(4096).optional(),
  }).strict(), req.body);

  if (!body.accessToken && !body.idToken) {
    return res.status(400).json({ error: 'Google token is required' });
  }

  let googleProfile;
  if (body.idToken) {
    const resp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(body.idToken)}`);
    const info = await resp.json().catch(() => ({}));
    if (!resp.ok || !info.email || info.email_verified === 'false') {
      return res.status(401).json({ error: 'Invalid or unverified Google ID token' });
    }
    const configuredClientId = process.env.GOOGLE_CLIENT_ID?.trim();
    if (configuredClientId && info.aud !== configuredClientId) {
      return res.status(401).json({ error: 'Google token audience mismatch' });
    }
    googleProfile = {
      sub: String(info.sub),
      email: String(info.email).toLowerCase(),
      name: String(info.name || info.email.split('@')[0]).slice(0, 80),
    };
  } else {
    const resp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${body.accessToken}` },
    });
    const info = await resp.json().catch(() => ({}));
    if (!resp.ok || !info.email || info.email_verified === false) {
      return res.status(401).json({ error: 'Invalid or unverified Google access token' });
    }
    googleProfile = {
      sub: String(info.sub),
      email: String(info.email).toLowerCase(),
      name: String(info.name || info.email.split('@')[0]).slice(0, 80),
    };
  }

  let user = await User.findOne({
    $or: [{ googleId: googleProfile.sub }, { email: googleProfile.email }],
  });

  if (!user) {
    const assignedAgentId = await nextAgentId();
    user = await User.create({
      displayName: googleProfile.name,
      email: googleProfile.email,
      authProvider: 'google',
      googleId: googleProfile.sub,
      role: supervisorEmails.has(googleProfile.email) ? 'supervisor' : 'agent',
      agentId: assignedAgentId,
      presence: { online: true, lastSeenAt: new Date() },
    });
  } else if (!user.googleId) {
    user.googleId = googleProfile.sub;
  }

  return res.json(await completeUserLogin(user));
}));

app.get('/api/me', requireAuth, asyncRoute(async (req, res) => {
  const user = await User.findById(req.userId).select('displayName email role agentId');
  if (!user) return res.status(401).json({ error: 'Account no longer exists' });
  const agentId = user.agentId || await ensureAgentId(user);
  return res.json({ id: user.id, displayName: user.displayName, email: user.email, role: user.role, agentId });
}));

app.get('/api/agents', requireAuth, asyncRoute(async (req, res) => {
  const onlineSince = new Date(Date.now() - 90_000);
  const agents = await User.find({ role: { $in: ['agent', 'supervisor'] } })
    .select('displayName role agentId presence.online presence.lastSeenAt').sort({ displayName: 1 }).lean();
  const directory = [];
  for (const agent of agents) {
    const agentId = agent.agentId || await ensureAgentIdById(agent._id);
    const lastSeenAt = agent.presence?.lastSeenAt ?? null;
    directory.push({
      id: String(agent._id),
      displayName: agent.displayName,
      role: agent.role,
      agentId,
      online: Boolean(agent.presence?.online && lastSeenAt && lastSeenAt >= onlineSince),
      lastSeenAt,
    });
  }
  directory.sort((left, right) => Number(right.online) - Number(left.online) || left.displayName.localeCompare(right.displayName));
  return res.json(directory);
}));

app.put('/api/presence', requireAuth, asyncRoute(async (req, res) => {
  const user = await User.findByIdAndUpdate(req.userId, {
    $set: { 'presence.online': true, 'presence.lastSeenAt': new Date() },
  }, { new: true }).select('_id');
  if (!user) return res.status(401).json({ error: 'Account no longer exists' });
  return res.sendStatus(204);
}));

app.post('/api/presence/offline', requireAuth, asyncRoute(async (req, res) => {
  const user = await User.findByIdAndUpdate(req.userId, {
    $set: { 'presence.online': false, 'presence.lastSeenAt': new Date(0) },
  });
  if (user && (user.role === 'agent' || user.role === 'supervisor')) {
    const shift = await AgentShift.findOne({ agentId: req.userId, status: 'active' }).sort({ loginAt: -1 });
    if (shift) {
      const logoutAt = new Date();
      shift.logoutAt = logoutAt;
      shift.durationMinutes = Math.max(1, Math.round((logoutAt - shift.loginAt) / 60000));
      shift.status = 'completed';
      await shift.save();
      console.log(`[MANAGER NOTIFICATION] Agent logged out: ${shift.agentName} (${shift.email}) at ${logoutAt.toLocaleTimeString()}. Shift duration: ${shift.durationMinutes} min`);
    }
  }
  return res.sendStatus(204);
}));

app.get('/api/agent-shifts', requireAuth, asyncRoute(async (req, res) => {
  const user = await User.findById(req.userId).select('role');
  if (!user || !['agent', 'supervisor'].includes(user.role)) {
    return res.status(403).json({ error: 'Only agents and supervisors can view shift logs' });
  }

  // Auto-close active shifts whose last heartbeat was > 90 seconds ago
  const onlineSince = new Date(Date.now() - 90_000);
  const activeShifts = await AgentShift.find({ status: 'active' }).populate('agentId', 'presence');
  for (const shift of activeShifts) {
    const presence = shift.agentId?.presence;
    if (presence && (!presence.online || (presence.lastSeenAt && presence.lastSeenAt < onlineSince))) {
      const logoutAt = presence.lastSeenAt || new Date();
      shift.logoutAt = logoutAt;
      shift.durationMinutes = Math.max(1, Math.round((logoutAt - shift.loginAt) / 60000));
      shift.status = 'completed';
      await shift.save();
    }
  }

  const shifts = await AgentShift.find().sort({ loginAt: -1 }).limit(100).lean();
  return res.json(shifts.map((s) => ({
    id: String(s._id),
    agentId: String(s.agentId?._id || s.agentId),
    agentName: s.agentName,
    email: s.email,
    loginAt: s.loginAt,
    logoutAt: s.logoutAt,
    durationMinutes: s.durationMinutes,
    status: s.status,
  })));
}));

const createQueueSchema = z.object({
  name: z.string().trim().min(2, 'Queue name must be at least 2 characters').max(80),
  description: z.string().trim().max(200).optional(),
  strategy: z.enum(['Ring All', 'Round Robin', 'Least Recent', 'Callback']).optional(),
});

async function formatQueueList(currentUserId) {
  const onlineSince = new Date(Date.now() - 90_000);
  const [queues, onlineUsers, waitingAgg] = await Promise.all([
    Queue.find().sort({ name: 1 }).lean(),
    User.find({
      role: { $in: ['agent', 'supervisor'] },
      'presence.online': true,
      'presence.lastSeenAt': { $gte: onlineSince },
    }).select('_id').lean(),
    Conversation.aggregate([
      { $match: { status: 'waiting', queueName: { $ne: '' } } },
      { $group: { _id: '$queueName', count: { $sum: 1 } } },
    ]),
  ]);

  const onlineSet = new Set(onlineUsers.map((u) => String(u._id)));
  const waitingMap = new Map(waitingAgg.map((row) => [String(row._id), Number(row.count || 0)]));
  const me = String(currentUserId);

  return queues.map((q) => {
    const memberIds = (q.agentIds || []).map((id) => String(id));
    const loggedInCount = memberIds.filter((id) => onlineSet.has(id)).length;
    return {
      id: String(q._id),
      name: q.name,
      description: q.description || '',
      strategy: q.strategy || 'Ring All',
      loggedInCount,
      waitingCount: waitingMap.get(q.name) || 0,
      joined: memberIds.includes(me),
      agentIds: memberIds,
      createdAt: q.createdAt,
    };
  });
}

app.get('/api/queues', requireAuth, asyncRoute(async (req, res) => {
  const list = await formatQueueList(req.userId);
  return res.json(list);
}));

app.post('/api/queues', requireAuth, asyncRoute(async (req, res) => {
  const parsed = createQueueSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid queue details' });
  }
  const { name, description, strategy } = parsed.data;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const existing = await Queue.findOne({ name: { $regex: `^${escaped}$`, $options: 'i' } }).lean();
  if (existing) {
    return res.status(409).json({ error: 'A queue with this name already exists' });
  }
  const created = await Queue.create({
    name,
    description: description || '',
    strategy: strategy || 'Ring All',
    agentIds: [req.userId],
    createdBy: req.userId,
  });
  const list = await formatQueueList(req.userId);
  const item = list.find((q) => q.id === String(created._id));
  return res.status(201).json(item || {
    id: String(created._id),
    name: created.name,
    description: created.description,
    strategy: created.strategy,
    loggedInCount: 1,
    waitingCount: 0,
    joined: true,
    agentIds: [String(req.userId)],
    createdAt: created.createdAt,
  });
}));

app.post('/api/queues/:queueId/toggle', requireAuth, asyncRoute(async (req, res) => {
  const { queueId } = req.params;
  if (!mongoose.isValidObjectId(queueId)) {
    return res.status(400).json({ error: 'Invalid queue ID' });
  }
  const queue = await Queue.findById(queueId);
  if (!queue) return res.status(404).json({ error: 'Queue not found' });

  const me = String(req.userId);
  const alreadyJoined = (queue.agentIds || []).some((id) => String(id) === me);
  if (alreadyJoined) {
    queue.agentIds = queue.agentIds.filter((id) => String(id) !== me);
  } else {
    queue.agentIds.push(req.userId);
  }
  await queue.save();

  const list = await formatQueueList(req.userId);
  const updated = list.find((q) => q.id === String(queue._id));
  return res.json(updated);
}));

app.delete('/api/queues/:queueId', requireAuth, asyncRoute(async (req, res) => {
  const { queueId } = req.params;
  if (!mongoose.isValidObjectId(queueId)) {
    return res.status(400).json({ error: 'Invalid queue ID' });
  }
  const deleted = await Queue.findByIdAndDelete(queueId);
  if (!deleted) return res.status(404).json({ error: 'Queue not found' });
  return res.json({ success: true, id: String(deleted._id) });
}));

// ── Supervisor / Admin Console Endpoints ───────────────────────────────────
app.get('/api/supervisor/overview', requireAuth, requireSupervisor, asyncRoute(async (req, res) => {
  const onlineSince = new Date(Date.now() - 90_000);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const [users, queues, activeCallsRaw, recentCallsRaw, shiftsRaw, conversationsRaw, todayCallsAgg] = await Promise.all([
    User.find({ role: { $in: ['agent', 'supervisor'] } })
      .select('displayName email role agentId presence createdAt').sort({ displayName: 1 }).lean(),
    formatQueueList(req.userId),
    CallLog.find({ status: { $in: ['initiated', 'ringing', 'in-progress'] } })
      .sort({ startedAt: -1 }).limit(100).lean(),
    CallLog.find().sort({ startedAt: -1 }).limit(100).lean(),
    AgentShift.find().sort({ loginAt: -1 }).limit(100).lean(),
    Conversation.find().sort({ lastMessageAt: -1, updatedAt: -1 }).limit(100)
      .populate('participantIds', 'displayName role')
      .populate('assignedAgentId', 'displayName email').lean(),
    CallLog.aggregate([
      { $match: { startedAt: { $gte: startOfToday } } },
      { $group: { _id: '$ownerId', count: { $sum: 1 } } },
    ]),
  ]);

  const userMap = new Map(users.map((u) => [String(u._id), u]));
  const todayCallsByOwner = new Map(todayCallsAgg.map((row) => [String(row._id), Number(row.count || 0)]));
  const activeShiftByAgent = new Map();
  for (const s of shiftsRaw) {
    const aid = String(s.agentId);
    if (s.status === 'active' && !activeShiftByAgent.has(aid)) {
      activeShiftByAgent.set(aid, s);
    }
  }

  const agents = [];
  for (const u of users) {
    const id = String(u._id);
    const agentId = u.agentId || await ensureAgentIdById(u._id);
    const lastSeenAt = u.presence?.lastSeenAt ?? null;
    const online = Boolean(u.presence?.online && lastSeenAt && lastSeenAt >= onlineSince);
    const activeShift = activeShiftByAgent.get(id) || null;
    const shiftMinutes = activeShift
      ? Math.max(0, Math.round((now - new Date(activeShift.loginAt)) / 60000))
      : 0;
    const joinedQueues = queues.filter((q) => q.agentIds.includes(id)).map((q) => q.name);
    const activeCallCount = activeCallsRaw.filter((c) => String(c.ownerId) === id).length;

    agents.push({
      id,
      agentId,
      displayName: u.displayName,
      email: u.email,
      role: u.role,
      online,
      lastSeenAt,
      joinedQueues,
      callsToday: todayCallsByOwner.get(id) || 0,
      activeCallCount,
      activeShiftLoginAt: activeShift?.loginAt || null,
      activeShiftMinutes: shiftMinutes,
    });
  }
  agents.sort((a, b) => Number(b.online) - Number(a.online) || a.displayName.localeCompare(b.displayName));

  const formatCall = (c) => ({
    id: String(c._id),
    callSid: c.callSid,
    ownerId: String(c.ownerId),
    ownerName: userMap.get(String(c.ownerId))?.displayName || 'Unknown',
    from: c.from,
    to: c.to,
    direction: c.direction || 'outbound',
    mode: c.mode || 'live',
    status: c.status,
    startedAt: c.startedAt,
    answeredAt: c.answeredAt,
    endedAt: c.endedAt,
    durationSeconds: c.durationSeconds || 0,
    transferredTo: c.transferredTo || null,
    transferredBy: c.transferredBy || null,
  });

  const activeCalls = activeCallsRaw.map(formatCall);
  const recentCalls = recentCallsRaw.map(formatCall);

  const shifts = shiftsRaw.map((s) => ({
    id: String(s._id),
    agentId: String(s.agentId),
    agentName: s.agentName,
    email: s.email,
    loginAt: s.loginAt,
    logoutAt: s.logoutAt,
    durationMinutes: s.status === 'active'
      ? Math.max(0, Math.round((now - new Date(s.loginAt)) / 60000))
      : s.durationMinutes,
    status: s.status,
  }));

  const conversations = conversationsRaw.map((conv) => ({
    id: String(conv._id),
    channel: conv.channel,
    contactName: conv.externalContact?.displayName || null,
    contactAddress: conv.externalContact?.id || null,
    participants: (conv.participantIds || []).map((p) => ({
      id: String(p._id || p),
      displayName: p.displayName || 'User',
    })),
    queueName: conv.queueName || '',
    status: conv.status || 'waiting',
    assignedAgentId: conv.assignedAgentId ? String(conv.assignedAgentId._id || conv.assignedAgentId) : null,
    assignedAgentName: conv.assignedAgentId?.displayName || null,
    lastMessageText: conv.lastMessageText || '',
    lastMessageAt: conv.lastMessageAt || null,
    lastSenderName: conv.lastSenderName || '',
  }));

  const callsToday = recentCallsRaw.filter((c) => new Date(c.startedAt) >= startOfToday).length;
  const openConversations = conversations.filter((c) => c.status !== 'closed').length;
  const waitingConversations = conversations.filter((c) => c.status === 'waiting').length;

  return res.json({
    summary: {
      agentsOnline: agents.filter((a) => a.online).length,
      totalAgents: agents.length,
      activeCalls: activeCalls.length,
      callsToday,
      queuesCount: queues.length,
      openConversations,
      waitingConversations,
      activeShifts: shifts.filter((s) => s.status === 'active').length,
    },
    agents,
    activeCalls,
    recentCalls,
    shifts,
    conversations,
    queues,
  });
}));

app.post('/api/supervisor/calls/:callId/redirect', requireAuth, requireSupervisor, asyncRoute(async (req, res) => {
  const { callId } = req.params;
  if (!mongoose.isValidObjectId(callId)) return res.status(400).json({ error: 'Invalid call ID' });
  const body = parse(z.object({
    targetAgentId: z.string().trim().optional(),
    destination: z.string().trim().max(64).optional(),
  }), req.body);

  if (!body.targetAgentId && !body.destination) {
    return res.status(400).json({ error: 'Choose a target agent or enter a phone number' });
  }

  const call = await CallLog.findById(callId);
  if (!call) return res.status(404).json({ error: 'Call not found' });

  let targetLabel = body.destination || '';
  if (body.targetAgentId) {
    if (!mongoose.isValidObjectId(body.targetAgentId)) {
      return res.status(400).json({ error: 'Invalid target agent ID' });
    }
    const targetAgent = await User.findById(body.targetAgentId).select('displayName').lean();
    if (!targetAgent) return res.status(404).json({ error: 'Target agent not found' });
    targetLabel = targetAgent.displayName;
    call.ownerId = body.targetAgentId;
  }

  if (call.mode === 'live' && body.destination && call.callSid?.startsWith('CA')) {
    requireTwilioConfig();
    const twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
    const twiml = new twilio.twiml.VoiceResponse();
    const dial = twiml.dial({ callerId: process.env.TWILIO_CALLER_ID });
    dial.number(body.destination);
    await twilioClient.calls(call.callSid).update({ twiml: twiml.toString() });
    call.status = 'completed';
    call.endedAt = new Date();
  }

  call.transferredTo = targetLabel;
  call.transferredBy = req.supervisor.displayName;
  await call.save();

  return res.json({
    success: true,
    id: String(call._id),
    ownerId: String(call.ownerId),
    transferredTo: targetLabel,
    transferredBy: req.supervisor.displayName,
    status: call.status,
  });
}));

app.post('/api/supervisor/calls/:callId/end', requireAuth, requireSupervisor, asyncRoute(async (req, res) => {
  const { callId } = req.params;
  if (!mongoose.isValidObjectId(callId)) return res.status(400).json({ error: 'Invalid call ID' });
  const call = await CallLog.findById(callId);
  if (!call) return res.status(404).json({ error: 'Call not found' });

  if (call.mode === 'live' && call.callSid?.startsWith('CA')) {
    try {
      requireTwilioConfig();
      const twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
      await twilioClient.calls(call.callSid).update({ status: 'completed' });
    } catch {
      // Mark ended in DB even if Twilio already hung up
    }
  }

  const endedAt = new Date();
  call.status = 'completed';
  call.endedAt = endedAt;
  call.durationSeconds = Math.max(0, Math.round((endedAt - new Date(call.startedAt)) / 1000));
  call.transferredBy = req.supervisor.displayName;
  await call.save();

  return res.json({ success: true, id: String(call._id), status: call.status });
}));

app.patch('/api/supervisor/conversations/:conversationId/assign', requireAuth, requireSupervisor, asyncRoute(async (req, res) => {
  const { conversationId } = req.params;
  if (!mongoose.isValidObjectId(conversationId)) return res.status(400).json({ error: 'Invalid conversation ID' });
  const body = parse(z.object({
    assignedAgentId: z.string().nullable().optional(),
    queueName: z.string().trim().max(80).optional(),
    status: z.enum(['waiting', 'assigned', 'closed']).optional(),
  }), req.body);

  const update = {};
  let assignedName = null;
  if (body.assignedAgentId !== undefined) {
    if (body.assignedAgentId === null || body.assignedAgentId === '') {
      update.assignedAgentId = null;
    } else {
      if (!mongoose.isValidObjectId(body.assignedAgentId)) {
        return res.status(400).json({ error: 'Invalid agent ID' });
      }
      const agentDoc = await User.findById(body.assignedAgentId).select('displayName').lean();
      if (!agentDoc) return res.status(404).json({ error: 'Agent not found' });
      update.assignedAgentId = body.assignedAgentId;
      assignedName = agentDoc.displayName;
    }
  }
  if (body.queueName !== undefined) update.queueName = body.queueName;
  if (body.status !== undefined) update.status = body.status;

  const updated = await Conversation.findByIdAndUpdate(
    conversationId,
    { $set: update },
    { new: true },
  ).populate('assignedAgentId', 'displayName').lean();

  if (!updated) return res.status(404).json({ error: 'Conversation not found' });

  if (assignedName) {
    await logSystemEvent(updated._id, `Conversation assigned to ${assignedName} by ${req.supervisor.displayName}`);
  } else if (body.assignedAgentId === null || body.assignedAgentId === '') {
    await logSystemEvent(updated._id, `Conversation moved back to unassigned by ${req.supervisor.displayName}`);
  }
  if (body.queueName) {
    await logSystemEvent(updated._id, `Conversation transferred to ${body.queueName} by ${req.supervisor.displayName}`);
  }
  if (body.status === 'closed') {
    await logSystemEvent(updated._id, `Conversation closed by ${req.supervisor.displayName}`);
  }

  return res.json({
    id: String(updated._id),
    queueName: updated.queueName || '',
    status: updated.status,
    assignedAgentId: updated.assignedAgentId ? String(updated.assignedAgentId._id || updated.assignedAgentId) : null,
    assignedAgentName: updated.assignedAgentId?.displayName || null,
  });
}));

app.patch('/api/supervisor/users/:userId/role', requireAuth, requireSupervisor, asyncRoute(async (req, res) => {
  const { userId } = req.params;
  if (!mongoose.isValidObjectId(userId)) return res.status(400).json({ error: 'Invalid user ID' });
  const { role } = parse(z.object({ role: z.enum(['agent', 'supervisor']) }), req.body);
  if (String(userId) === String(req.userId) && role !== 'supervisor') {
    return res.status(400).json({ error: 'You cannot remove your own supervisor role' });
  }
  const updated = await User.findByIdAndUpdate(userId, { $set: { role } }, { new: true })
    .select('displayName email role').lean();
  if (!updated) return res.status(404).json({ error: 'User not found' });
  return res.json({
    id: String(updated._id),
    displayName: updated.displayName,
    email: updated.email,
    role: updated.role,
  });
}));

// ── Agent Dashboard & Notes ────────────────────────────────────────────────
app.get('/api/dashboard', requireAuth, asyncRoute(async (req, res) => {
  const onlineSince = new Date(Date.now() - 90_000);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const [users, queues, activeCallsRaw, openConvsRaw, todayConvsRaw, activeShiftsRaw, todayCallsRaw] = await Promise.all([
    User.find({ role: { $in: ['agent', 'supervisor'] } })
      .select('displayName role agentId presence').sort({ displayName: 1 }).lean(),
    formatQueueList(req.userId),
    CallLog.find({ status: { $in: ['initiated', 'ringing', 'in-progress'] } }).select('ownerId startedAt').lean(),
    Conversation.find({ status: { $ne: 'closed' } })
      .select('channel participantIds assignedAgentId queueName status createdAt lastMessageAt').lean(),
    Conversation.find({
      $or: [{ lastMessageAt: { $gte: startOfToday } }, { createdAt: { $gte: startOfToday } }],
    }).select('channel participantIds assignedAgentId queueName status createdAt lastMessageAt').lean(),
    AgentShift.find({ status: 'active' }).sort({ loginAt: -1 }).lean(),
    CallLog.find({ ownerId: req.userId, startedAt: { $gte: startOfToday } })
      .select('startedAt answeredAt durationSeconds status').lean(),
  ]);

  const activeShiftMap = new Map();
  for (const s of activeShiftsRaw) {
    const aid = String(s.agentId);
    if (!activeShiftMap.has(aid)) activeShiftMap.set(aid, s);
  }

  const chatLimit = 3;
  const messagingLimit = 5;
  const emailLimit = 10;
  const totalCapacity = chatLimit + messagingLimit + emailLimit; // 18 (or 32 with voice)

  const agents = [];
  for (const u of users) {
    const id = String(u._id);
    const agentId = u.agentId || await ensureAgentIdById(u._id);
    const lastSeenAt = u.presence?.lastSeenAt ?? null;
    const online = Boolean(u.presence?.online && lastSeenAt && lastSeenAt >= onlineSince);
    const activeShift = activeShiftMap.get(id);
    const stateMinutes = online && activeShift
      ? Math.max(1, Math.round((now - new Date(activeShift.loginAt)) / 60000))
      : 0;

    const callsCount = activeCallsRaw.filter((c) => String(c.ownerId) === id).length;
    const liveChatCount = openConvsRaw.filter(
      (c) => c.channel === 'internal' && (c.participantIds || []).some((p) => String(p) === id)
    ).length;
    const messagingCount = openConvsRaw.filter(
      (c) => c.channel === 'whatsapp' && String(c.assignedAgentId) === id
    ).length;
    const activeUnits = callsCount + liveChatCount + messagingCount;
    const workloadPct = Math.min(100, Math.round((activeUnits / totalCapacity) * 100));

    agents.push({
      id,
      displayName: u.displayName,
      agentId,
      role: u.role,
      online,
      stateMinutes,
      callsCount,
      liveChatCount,
      liveChatLimit: chatLimit,
      messagingCount,
      messagingLimit,
      emailCount: 0,
      emailLimit,
      activeUnits,
      totalCapacity,
      workloadPct,
    });
  }

  // My Performance metrics for the logged-in user
  const meId = String(req.userId);
  const myAgentRow = agents.find((a) => a.id === meId);
  const myJoinedQueues = queues.filter((q) => q.joined).map((q) => q.name);

  const myTodayConvs = todayConvsRaw.filter((c) =>
    c.channel === 'whatsapp'
      ? String(c.assignedAgentId) === meId
      : (c.participantIds || []).some((p) => String(p) === meId)
  );
  const myCarriedOver = openConvsRaw.filter((c) => {
    const mine = c.channel === 'whatsapp'
      ? String(c.assignedAgentId) === meId
      : (c.participantIds || []).some((p) => String(p) === meId);
    return mine && new Date(c.createdAt) < startOfToday;
  }).length;
  const myClosedToday = myTodayConvs.filter((c) => c.status === 'closed').length;

  const queueCounts = {};
  const channelCounts = { WhatsApp: 0, 'Live Chat': 0, Voice: todayCallsRaw.length };
  for (const c of myTodayConvs) {
    if (c.channel === 'whatsapp') {
      channelCounts.WhatsApp += 1;
      if (c.queueName) queueCounts[c.queueName] = (queueCounts[c.queueName] || 0) + 1;
    } else {
      channelCounts['Live Chat'] += 1;
    }
  }

  const byQueue = Object.entries(queueCounts).map(([label, count]) => ({ label, count }));
  const byChannel = Object.entries(channelCounts)
    .filter(([, count]) => count > 0)
    .map(([label, count]) => ({ label, count }));

  const answeredCalls = todayCallsRaw.filter((c) => c.answeredAt);
  const avgSpeedSeconds = answeredCalls.length
    ? Math.round(answeredCalls.reduce((s, c) => s + Math.max(0, (new Date(c.answeredAt) - new Date(c.startedAt)) / 1000), 0) / answeredCalls.length)
    : 0;
  const completedCalls = todayCallsRaw.filter((c) => c.status === 'completed');
  const avgHandleSeconds = completedCalls.length
    ? Math.round(completedCalls.reduce((s, c) => s + (c.durationSeconds || 0), 0) / completedCalls.length)
    : 0;

  return res.json({
    agents,
    queues,
    myPerformance: {
      workloadPct: myAgentRow?.workloadPct ?? 0,
      capacityByChannel: {
        calls: myAgentRow?.callsCount ?? 0,
        liveChat: myAgentRow?.liveChatCount ?? 0,
        messaging: myAgentRow?.messagingCount ?? 0,
        email: 0,
      },
      carriedOver: myCarriedOver,
      todayConversations: myTodayConvs.length,
      closedToday: myClosedToday,
      avgSpeedSeconds,
      avgHandleSeconds,
      byQueue,
      byChannel,
      assignedQueues: myJoinedQueues,
      assignedChannels: ['Voice', 'WhatsApp'],
    },
  });
}));

app.get('/api/notes', requireAuth, asyncRoute(async (req, res) => {
  const notes = await AgentNote.find({
    $or: [{ visibility: 'team' }, { authorId: req.userId }],
  }).sort({ createdAt: -1 }).limit(50).lean();

  return res.json(notes.map((n) => ({
    id: String(n._id),
    authorId: String(n.authorId),
    authorName: n.authorName,
    text: n.text,
    visibility: n.visibility,
    createdAt: n.createdAt,
  })));
}));

app.post('/api/notes', requireAuth, asyncRoute(async (req, res) => {
  const body = parse(z.object({
    text: z.string().trim().min(1, 'Note cannot be empty').max(1000),
    visibility: z.enum(['personal', 'team']).optional().default('team'),
  }), req.body);

  const author = await User.findById(req.userId).select('displayName').lean();
  if (!author) return res.status(401).json({ error: 'Account no longer exists' });

  const note = await AgentNote.create({
    authorId: req.userId,
    authorName: author.displayName,
    text: body.text,
    visibility: body.visibility,
  });

  return res.status(201).json({
    id: String(note._id),
    authorId: String(note.authorId),
    authorName: note.authorName,
    text: note.text,
    visibility: note.visibility,
    createdAt: note.createdAt,
  });
}));

app.delete('/api/notes/:noteId', requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.noteId)) {
    return res.status(400).json({ error: 'Invalid note ID' });
  }
  const note = await AgentNote.findById(req.params.noteId);
  if (!note) return res.status(404).json({ error: 'Note not found' });
  const requester = await User.findById(req.userId).select('role').lean();
  if (String(note.authorId) !== String(req.userId) && requester?.role !== 'supervisor') {
    return res.status(403).json({ error: 'You can only delete your own notes' });
  }
  await AgentNote.deleteOne({ _id: note._id });
  return res.json({ success: true, id: String(note._id) });
}));

// ── Settings Endpoints ─────────────────────────────────────────────────────
app.get('/api/settings/banned-customers', requireAuth, asyncRoute(async (req, res) => {
  const list = await BannedCustomer.find().sort({ createdAt: -1 }).lean();
  return res.json(list.map((b) => ({
    id: String(b._id),
    name: b.name,
    email: b.email || '',
    customerId: b.customerId || '',
    ipAddress: b.ipAddress || '',
    startDate: b.startDate,
    endDate: b.endDate || null,
    reason: b.reason || '',
    bannedByName: b.bannedByName,
  })));
}));

app.post('/api/settings/banned-customers', requireAuth, asyncRoute(async (req, res) => {
  const body = parse(z.object({
    name: z.string().trim().min(1, 'Customer name is required').max(120),
    email: z.string().trim().max(254).optional().default(''),
    customerId: z.string().trim().max(80).optional().default(''),
    ipAddress: z.string().trim().max(64).optional().default(''),
    endDate: z.string().trim().optional().nullable(),
    reason: z.string().trim().max(300).optional().default(''),
  }), req.body);

  const actor = await User.findById(req.userId).select('displayName').lean();
  if (!actor) return res.status(401).json({ error: 'Account no longer exists' });

  const created = await BannedCustomer.create({
    name: body.name,
    email: body.email,
    customerId: body.customerId,
    ipAddress: body.ipAddress,
    startDate: new Date(),
    endDate: body.endDate ? new Date(body.endDate) : null,
    reason: body.reason,
    bannedById: req.userId,
    bannedByName: actor.displayName,
  });

  return res.status(201).json({
    id: String(created._id),
    name: created.name,
    email: created.email,
    customerId: created.customerId,
    ipAddress: created.ipAddress,
    startDate: created.startDate,
    endDate: created.endDate,
    reason: created.reason,
    bannedByName: created.bannedByName,
  });
}));

app.delete('/api/settings/banned-customers/:id', requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const deleted = await BannedCustomer.findByIdAndDelete(req.params.id);
  if (!deleted) return res.status(404).json({ error: 'Entry not found' });
  return res.json({ success: true, id: String(deleted._id) });
}));

app.get('/api/settings/canned-responses', requireAuth, asyncRoute(async (req, res) => {
  const list = await CannedResponse.find().sort({ shortcut: 1 }).lean();
  return res.json(list.map((r) => ({
    id: String(r._id),
    shortcut: r.shortcut,
    title: r.title,
    body: r.body,
    createdByName: r.createdByName,
  })));
}));

app.post('/api/settings/canned-responses', requireAuth, asyncRoute(async (req, res) => {
  const body = parse(z.object({
    shortcut: z.string().trim().min(1).max(40),
    title: z.string().trim().min(1).max(120),
    body: z.string().trim().min(1).max(2000),
  }), req.body);
  const actor = await User.findById(req.userId).select('displayName').lean();
  const created = await CannedResponse.create({
    shortcut: body.shortcut,
    title: body.title,
    body: body.body,
    createdById: req.userId,
    createdByName: actor?.displayName || 'Agent',
  });
  return res.status(201).json({
    id: String(created._id),
    shortcut: created.shortcut,
    title: created.title,
    body: created.body,
    createdByName: created.createdByName,
  });
}));

app.delete('/api/settings/canned-responses/:id', requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const deleted = await CannedResponse.findByIdAndDelete(req.params.id);
  if (!deleted) return res.status(404).json({ error: 'Canned response not found' });
  return res.json({ success: true, id: String(deleted._id) });
}));

app.get('/api/settings/whatsapp-templates', requireAuth, asyncRoute(async (req, res) => {
  const list = await WhatsAppTemplate.find().sort({ createdAt: -1 }).lean();
  return res.json(list.map((t) => ({
    id: String(t._id),
    name: t.name,
    category: t.category,
    language: t.language,
    body: t.body,
  })));
}));

app.post('/api/settings/whatsapp-templates', requireAuth, asyncRoute(async (req, res) => {
  const body = parse(z.object({
    name: z.string().trim().min(1).max(100),
    category: z.enum(['Utility', 'Support', 'Marketing']).optional().default('Utility'),
    language: z.string().trim().max(20).optional().default('en'),
    body: z.string().trim().min(1).max(2000),
  }), req.body);
  const created = await WhatsAppTemplate.create({
    ...body,
    createdById: req.userId,
  });
  return res.status(201).json({
    id: String(created._id),
    name: created.name,
    category: created.category,
    language: created.language,
    body: created.body,
  });
}));

app.delete('/api/settings/whatsapp-templates/:id', requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID' });
  const deleted = await WhatsAppTemplate.findByIdAndDelete(req.params.id);
  if (!deleted) return res.status(404).json({ error: 'Template not found' });
  return res.json({ success: true, id: String(deleted._id) });
}));

app.get('/api/settings/preferences', requireAuth, asyncRoute(async (req, res) => {
  let doc = await UserSettings.findOne({ userId: req.userId }).lean();
  if (!doc) {
    doc = await UserSettings.create({ userId: req.userId });
  }
  return res.json({
    desktopNotifications: doc.desktopNotifications,
    soundAlerts: doc.soundAlerts,
    autoAnswer: doc.autoAnswer,
    ringtone: doc.ringtone,
    voiceAlertOnQueueWait: doc.voiceAlertOnQueueWait,
    emailSignature: doc.emailSignature || '',
  });
}));

app.patch('/api/settings/preferences', requireAuth, asyncRoute(async (req, res) => {
  const body = parse(z.object({
    desktopNotifications: z.boolean().optional(),
    soundAlerts: z.boolean().optional(),
    autoAnswer: z.boolean().optional(),
    ringtone: z.string().trim().max(60).optional(),
    voiceAlertOnQueueWait: z.boolean().optional(),
    emailSignature: z.string().max(1000).optional(),
  }), req.body);

  const updated = await UserSettings.findOneAndUpdate(
    { userId: req.userId },
    { $set: body },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  ).lean();

  return res.json({
    desktopNotifications: updated.desktopNotifications,
    soundAlerts: updated.soundAlerts,
    autoAnswer: updated.autoAnswer,
    ringtone: updated.ringtone,
    voiceAlertOnQueueWait: updated.voiceAlertOnQueueWait,
    emailSignature: updated.emailSignature || '',
  });
}));

app.get('/api/conversations', requireAuth, asyncRoute(async (req, res) => {
  const user = await User.findById(req.userId).select('role');
  if (!user) return res.status(401).json({ error: 'Account no longer exists' });
  const isStaff = user.role === 'agent' || user.role === 'supervisor';
  const filter = isStaff
    ? (user.role === 'supervisor'
        ? { $or: [{ participantIds: req.userId }, { channel: 'whatsapp' }] }
        : { $or: [{ participantIds: req.userId }, { channel: 'whatsapp' }] })
    : { participantIds: req.userId, channel: 'internal' };
  const conversations = await Conversation.find(filter)
    .sort({ lastMessageAt: -1, updatedAt: -1 })
    .populate('participantIds', 'displayName')
    .populate('assignedAgentId', 'displayName');

  const results = [];
  for (const conversation of conversations) {
    if (!conversation.ticketId) {
      conversation.ticketId = await nextTicketId();
      await conversation.save();
    }
    const userReadTime = conversation.lastReadAt?.get?.(String(req.userId)) || conversation.lastReadAt?.[String(req.userId)];
    const isOwnMessage = conversation.lastSenderId && String(conversation.lastSenderId) === String(req.userId);
    const hasUnread = Boolean(
      conversation.lastMessageAt &&
      !isOwnMessage &&
      (!userReadTime || new Date(userReadTime).getTime() < new Date(conversation.lastMessageAt).getTime())
    );
    results.push({
      id: conversation.id,
      participants: conversation.participantIds,
      channel: conversation.channel,
      contactName: conversation.externalContact?.displayName || null,
      contactAddress: conversation.externalContact?.id || null,
      ticketId: conversation.ticketId || null,
      subject: conversation.subject || '',
      queueName: conversation.queueName || '',
      status: conversation.status || 'waiting',
      assignedAgentId: conversation.assignedAgentId ? String(conversation.assignedAgentId._id || conversation.assignedAgentId) : null,
      assignedAgentName: conversation.assignedAgentId?.displayName || null,
      lastMessageText: conversation.lastMessageText,
      lastMessageAt: conversation.lastMessageAt,
      lastSenderId: conversation.lastSenderId ? String(conversation.lastSenderId) : null,
      lastSenderName: conversation.lastSenderName || null,
      unread: hasUnread,
      unreadCount: hasUnread ? 1 : 0,
    });
  }
  return res.json(results);
}));

app.patch('/api/conversations/:conversationId', requireAuth, asyncRoute(async (req, res) => {
  const conversation = await findAccessibleConversation(req.params.conversationId, req.userId);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  const body = parse(z.object({
    subject: z.string().trim().max(160).optional(),
    status: z.enum(['waiting', 'assigned', 'closed']).optional(),
  }), req.body);
  const actor = await User.findById(req.userId).select('displayName').lean();
  const prevStatus = conversation.status;
  if (body.subject !== undefined) conversation.subject = body.subject;
  if (body.status !== undefined) {
    conversation.status = body.status;
    if (body.status === 'waiting') conversation.assignedAgentId = null;
  }
  await conversation.save();
  if (body.status && body.status !== prevStatus) {
    await logSystemEvent(conversation.id, `${actor?.displayName || 'Agent'} changed status to ${body.status}`);
  }
  return res.json({
    id: conversation.id,
    subject: conversation.subject,
    status: conversation.status,
    assignedAgentId: conversation.assignedAgentId ? String(conversation.assignedAgentId) : null,
  });
}));

app.post('/api/conversations/:conversationId/assign', requireAuth, asyncRoute(async (req, res) => {
  const conversation = await findAccessibleConversation(req.params.conversationId, req.userId);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  const body = parse(z.object({
    targetAgentId: z.string().nullable().optional(),
    queueName: z.string().trim().max(80).optional(),
  }), req.body);

  const actor = await User.findById(req.userId).select('displayName role').lean();
  if (!actor || !['agent', 'supervisor'].includes(actor.role)) {
    return res.status(403).json({ error: 'Only agents and supervisors can assign conversations' });
  }

  // Assigning to someone else or moving to unassigned/queue
  if (body.targetAgentId === null || body.targetAgentId === '') {
    conversation.assignedAgentId = null;
    conversation.status = 'waiting';
    if (body.queueName !== undefined) conversation.queueName = body.queueName;
    await conversation.save();
    const qNote = body.queueName ? ` (${body.queueName})` : '';
    await logSystemEvent(conversation.id, `Conversation moved to Unassigned${qNote} by ${actor.displayName}`);
  } else if (body.targetAgentId) {
    if (!mongoose.isValidObjectId(body.targetAgentId)) {
      return res.status(400).json({ error: 'Invalid target agent ID' });
    }
    const target = await User.findById(body.targetAgentId).select('displayName').lean();
    if (!target) return res.status(404).json({ error: 'Target agent not found' });
    conversation.assignedAgentId = body.targetAgentId;
    conversation.status = 'assigned';
    if (body.queueName !== undefined) conversation.queueName = body.queueName;
    await conversation.save();
    const isSelf = String(body.targetAgentId) === String(req.userId);
    const eventText = isSelf
      ? `${actor.displayName} assigned the conversation to themselves`
      : `Conversation assigned to ${target.displayName} by ${actor.displayName}`;
    await logSystemEvent(conversation.id, eventText);
  } else if (body.queueName !== undefined) {
    conversation.queueName = body.queueName;
    await conversation.save();
    await logSystemEvent(
      conversation.id,
      body.queueName
        ? `Conversation was transferred to ${body.queueName} by ${actor.displayName}`
        : `Queue cleared by ${actor.displayName}`
    );
  }

  const populated = await Conversation.findById(conversation.id).populate('assignedAgentId', 'displayName').lean();
  return res.json({
    id: String(populated._id),
    queueName: populated.queueName || '',
    status: populated.status,
    assignedAgentId: populated.assignedAgentId ? String(populated.assignedAgentId._id || populated.assignedAgentId) : null,
    assignedAgentName: populated.assignedAgentId?.displayName || null,
  });
}));

app.get('/api/conversations/:conversationId/history', requireAuth, asyncRoute(async (req, res) => {
  const conversation = await findAccessibleConversation(req.params.conversationId, req.userId);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  const extId = conversation.externalContact?.id;
  if (!extId) return res.json([]);
  const others = await Conversation.find({
    _id: { $ne: conversation._id },
    channel: 'whatsapp',
    'externalContact.id': extId,
  }).sort({ lastMessageAt: -1, createdAt: -1 }).limit(20).lean();
  return res.json(others.map((c) => ({
    id: String(c._id),
    ticketId: c.ticketId || null,
    subject: c.subject || c.lastMessageText || 'Conversation',
    status: c.status || 'waiting',
    lastMessageAt: c.lastMessageAt || c.createdAt,
  })));
}));

app.post('/api/conversations', requireAuth, asyncRoute(async (req, res) => {
  const body = parse(z.union([
    z.object({ userId: z.string().min(1) }).strict(),
    z.object({ email: z.email().max(254) }).strict(),
  ]), req.body);
  const peer = 'userId' in body
    ? (mongoose.isValidObjectId(body.userId) ? await User.findById(body.userId).select('_id displayName') : null)
    : await User.findOne({ email: body.email.toLowerCase() }).select('_id displayName');
  if (!peer) return res.status(404).json({ error: 'No account found for that email' });
  if (peer.id === req.userId) return res.status(400).json({ error: 'You cannot start a conversation with yourself' });
  const participantIds = [req.userId, peer.id].sort();
  const participantKey = participantIds.join(':');
  const conversation = await Conversation.findOneAndUpdate(
    { participantKey },
    { $setOnInsert: { participantIds, participantKey } },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  ).populate('participantIds', 'displayName');
  return res.status(200).json({
    id: conversation.id,
    participants: conversation.participantIds,
    lastMessageText: conversation.lastMessageText,
    lastMessageAt: conversation.lastMessageAt,
    unread: false,
    unreadCount: 0,
  });
}));

app.post('/api/conversations/:conversationId/read', requireAuth, asyncRoute(async (req, res) => {
  const conversation = await findAccessibleConversation(req.params.conversationId, req.userId);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  conversation.lastReadAt ??= new Map();
  conversation.lastReadAt.set(String(req.userId), new Date());
  await conversation.save();
  return res.sendStatus(204);
}));

async function findAccessibleConversation(conversationId, userId) {
  if (!mongoose.isValidObjectId(conversationId)) return null;
  const user = await User.findById(userId).select('role');
  if (!user) return null;
  const isStaff = user.role === 'agent' || user.role === 'supervisor';
  const access = isStaff
    ? { $or: [{ participantIds: userId }, { channel: 'whatsapp' }] }
    : { participantIds: userId, channel: 'internal' };
  return Conversation.findOne({ _id: conversationId, ...access });
}

app.post('/api/upload', requireAuth, asyncRoute(async (req, res) => {
  const body = parse(z.object({
    fileName: z.string().trim().min(1).max(255),
    fileType: z.string().trim().min(1).max(100),
    data: z.string().min(1),
  }).strict(), req.body);

  const cleanBase64 = body.data.replace(/^data:[^;]+;base64,/, '');
  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.length > 20 * 1024 * 1024) {
    return res.status(400).json({ error: 'File size exceeds maximum allowed limit (20MB)' });
  }

  const ext = path.extname(body.fileName) || '';
  const sanitizedBase = path.basename(body.fileName, ext).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40);
  const uniqueName = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${sanitizedBase}${ext}`;
  const filePath = path.join(uploadsDir, uniqueName);
  fs.writeFileSync(filePath, buffer);

  return res.status(201).json({
    url: `/uploads/${uniqueName}`,
    fileName: body.fileName,
    fileType: body.fileType,
    fileSize: buffer.length,
  });
}));

app.get('/api/conversations/:conversationId/messages', requireAuth, asyncRoute(async (req, res) => {
  const conversation = await findAccessibleConversation(req.params.conversationId, req.userId);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });

  // Mark as read for this user
  conversation.lastReadAt ??= new Map();
  conversation.lastReadAt.set(String(req.userId), new Date());
  await conversation.save();

  const messages = await Message.find({ conversationId: conversation.id })
    .sort({ createdAt: -1 }).limit(100).populate('senderId', 'displayName');
  return res.json(messages.reverse().map((message) => ({
    id: message.id,
    senderId: message.senderId?.id || null,
    senderName: message.senderId?.displayName || message.senderName,
    direction: message.direction,
    isPrivate: Boolean(message.isPrivate),
    text: message.isDeleted ? 'This message was deleted' : (message.text || ''),
    attachment: message.isDeleted ? null : (message.attachment || null),
    isDeleted: Boolean(message.isDeleted),
    isEdited: Boolean(message.isEdited),
    editedAt: message.editedAt || null,
    createdAt: message.createdAt,
  })));
}));

app.patch('/api/conversations/:conversationId/messages/:messageId', requireAuth, asyncRoute(async (req, res) => {
  const conversation = await findAccessibleConversation(req.params.conversationId, req.userId);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  if (!mongoose.isValidObjectId(req.params.messageId)) return res.status(404).json({ error: 'Message not found' });

  const message = await Message.findOne({ _id: req.params.messageId, conversationId: conversation.id });
  if (!message) return res.status(404).json({ error: 'Message not found' });

  if (String(message.senderId) !== String(req.userId)) {
    return res.status(403).json({ error: 'You can only edit your own messages' });
  }
  if (message.isDeleted) {
    return res.status(400).json({ error: 'Cannot edit a deleted message' });
  }

  const { text } = parse(z.object({ text: z.string().trim().min(1).max(4000) }).strict(), req.body);
  message.text = text;
  message.isEdited = true;
  message.editedAt = new Date();
  await message.save();

  const latestMessage = await Message.findOne({ conversationId: conversation.id }).sort({ createdAt: -1 });
  if (latestMessage && String(latestMessage._id) === String(message._id)) {
    conversation.lastMessageText = text;
    await conversation.save();
  }

  return res.json({
    id: message.id,
    senderId: req.userId,
    senderName: message.senderName,
    direction: message.direction,
    text: message.text,
    attachment: message.attachment,
    isDeleted: false,
    isEdited: true,
    editedAt: message.editedAt,
    createdAt: message.createdAt,
  });
}));

app.delete('/api/conversations/:conversationId/messages/:messageId', requireAuth, asyncRoute(async (req, res) => {
  const conversation = await findAccessibleConversation(req.params.conversationId, req.userId);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  if (!mongoose.isValidObjectId(req.params.messageId)) return res.status(404).json({ error: 'Message not found' });

  const message = await Message.findOne({ _id: req.params.messageId, conversationId: conversation.id });
  if (!message) return res.status(404).json({ error: 'Message not found' });

  if (String(message.senderId) !== String(req.userId)) {
    return res.status(403).json({ error: 'You can only delete your own messages' });
  }

  message.isDeleted = true;
  message.text = 'This message was deleted';
  message.attachment = null;
  await message.save();

  const latestMessage = await Message.findOne({ conversationId: conversation.id }).sort({ createdAt: -1 });
  if (latestMessage && String(latestMessage._id) === String(message._id)) {
    conversation.lastMessageText = 'This message was deleted';
    await conversation.save();
  }

  return res.json({
    id: message.id,
    isDeleted: true,
    text: 'This message was deleted',
  });
}));

app.delete('/api/conversations/:conversationId', requireAuth, asyncRoute(async (req, res) => {
  const conversation = await findAccessibleConversation(req.params.conversationId, req.userId);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });

  await Message.deleteMany({ conversationId: conversation.id });
  await Conversation.deleteOne({ _id: conversation.id });
  return res.json({ success: true, id: req.params.conversationId });
}));

app.post('/api/conversations/:conversationId/messages', requireAuth, asyncRoute(async (req, res) => {
  const conversation = await findAccessibleConversation(req.params.conversationId, req.userId);
  if (!conversation) return res.status(404).json({ error: 'Conversation not found' });
  const body = parse(z.object({
    text: z.string().max(4000).optional().default(''),
    isPrivate: z.boolean().optional().default(false),
    attachment: z.object({
      url: z.string().min(1).max(1000),
      fileName: z.string().max(255).optional().default('attachment'),
      fileType: z.string().max(100).optional().default('application/octet-stream'),
      fileSize: z.number().int().min(0).optional().default(0),
    }).optional().nullable(),
  }).strict(), req.body);

  const text = (body.text || '').trim();
  const isPrivate = Boolean(body.isPrivate);
  const attachment = body.attachment || null;
  if (!text && !attachment) {
    return res.status(400).json({ error: 'Cannot send an empty message' });
  }

  const sender = await User.findById(req.userId).select('displayName role');
  const isStaff = sender.role === 'agent' || sender.role === 'supervisor';
  if (conversation.channel === 'whatsapp' && !isStaff) {
    return res.status(403).json({ error: 'Only agents and supervisors can reply to WhatsApp conversations' });
  }

  // Private notes are NEVER sent externally to WhatsApp customers
  const providerMessageId = (conversation.channel === 'whatsapp' && !isPrivate)
    ? await sendWhatsAppMessage(conversation, text, attachment)
    : undefined;

  const message = await Message.create({
    conversationId: conversation.id,
    senderId: req.userId,
    senderName: sender.displayName,
    direction: conversation.channel === 'whatsapp' ? 'outbound' : 'internal',
    isPrivate,
    providerMessageId,
    text,
    attachment,
  });

  if (!isPrivate) {
    let preview = text;
    if (attachment) {
      if (attachment.fileType?.startsWith('audio/')) preview = '🎙️ Voice note';
      else if (attachment.fileType?.startsWith('image/')) preview = '📷 Photo';
      else preview = `📎 ${attachment.fileName || 'Attachment'}`;
    }
    conversation.lastMessageText = (preview || 'New message').slice(0, 4000);
    conversation.lastMessageAt = message.createdAt;
    conversation.lastSenderId = req.userId;
    conversation.lastSenderName = sender.displayName;
    if (conversation.channel === 'whatsapp' && !conversation.assignedAgentId) {
      conversation.assignedAgentId = req.userId;
      conversation.status = 'assigned';
    }
  }
  conversation.lastReadAt ??= new Map();
  conversation.lastReadAt.set(String(req.userId), message.createdAt);
  await conversation.save();

  return res.status(201).json({
    id: message.id,
    senderId: req.userId,
    senderName: sender.displayName,
    direction: message.direction,
    isPrivate: Boolean(message.isPrivate),
    text,
    attachment: message.attachment,
    createdAt: message.createdAt,
  });
}));

// ── Analytics Dashboard ────────────────────────────────────────────────────
app.get('/api/analytics', requireAuth, asyncRoute(async (req, res) => {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfWeek = new Date(startOfToday);
  startOfWeek.setDate(startOfToday.getDate() - startOfToday.getDay()); // Sunday
  const startOf30Days = new Date(now);
  startOf30Days.setDate(now.getDate() - 29);
  startOf30Days.setHours(0, 0, 0, 0);

  const requester = await User.findById(req.userId).select('role').lean();
  const isSupervisor = requester?.role === 'supervisor';

  // Supervisors see global call-center metrics; agents see their own calls
  const callFilter = isSupervisor
    ? { startedAt: { $gte: startOf30Days } }
    : { ownerId: req.userId, startedAt: { $gte: startOf30Days } };
  const recentCalls = await CallLog.find(callFilter)
    .select('status direction mode startedAt durationSeconds to from').lean();

  const completedCalls = recentCalls.filter((c) => c.status === 'completed' || c.status === 'in-progress');

  // Calls today
  const callsToday = recentCalls.filter((c) => new Date(c.startedAt) >= startOfToday).length;
  // Calls this week
  const callsThisWeek = recentCalls.filter((c) => new Date(c.startedAt) >= startOfWeek).length;
  // Calls total (last 30 days)
  const callsLast30 = recentCalls.length;

  // Average call duration (completed only)
  const totalDuration = completedCalls.reduce((sum, c) => sum + (c.durationSeconds || 0), 0);
  const avgDuration = completedCalls.length ? Math.round(totalDuration / completedCalls.length) : 0;

  // Calls by day (last 7 days)
  const callsByDay = [];
  for (let i = 6; i >= 0; i--) {
    const dayStart = new Date(startOfToday);
    dayStart.setDate(startOfToday.getDate() - i);
    const dayEnd = new Date(dayStart);
    dayEnd.setDate(dayStart.getDate() + 1);
    const label = dayStart.toLocaleDateString('en-ZA', { weekday: 'short' });
    const count = recentCalls.filter((c) => {
      const d = new Date(c.startedAt);
      return d >= dayStart && d < dayEnd;
    }).length;
    callsByDay.push({ label, count });
  }

  // Busiest hour today
  const hourCounts = {};
  recentCalls.filter((c) => new Date(c.startedAt) >= startOfToday).forEach((c) => {
    const h = new Date(c.startedAt).getHours();
    hourCounts[h] = (hourCounts[h] || 0) + 1;
  });
  const busiestHour = Object.entries(hourCounts).sort((a, b) => b[1] - a[1])[0];
  const busiestHourLabel = busiestHour ? `${busiestHour[0].padStart(2, '0')}:00` : null;

  // Top 5 dialled numbers
  const numberCount = {};
  recentCalls.filter((c) => c.direction === 'outbound').forEach((c) => {
    const num = c.to || 'Unknown';
    numberCount[num] = (numberCount[num] || 0) + 1;
  });
  const topNumbers = Object.entries(numberCount)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([number, count]) => ({ number, count }));

  // WhatsApp / internal chat inquiries (last 30 days) — global for all agents
  const thirtyDaysAgo = startOf30Days;
  const whatsappToday = await Conversation.countDocuments({
    channel: 'whatsapp',
    lastInboundAt: { $gte: startOfToday },
  });
  const whatsappThisWeek = await Conversation.countDocuments({
    channel: 'whatsapp',
    lastInboundAt: { $gte: startOfWeek },
  });
  const whatsappLast30 = await Conversation.countDocuments({
    channel: 'whatsapp',
    lastInboundAt: { $gte: thirtyDaysAgo },
  });
  const internalChatsLast30 = await Conversation.countDocuments({
    channel: 'internal',
    createdAt: { $gte: thirtyDaysAgo },
  });
  const openInquiries = await Conversation.countDocuments({
    channel: 'whatsapp',
    status: { $in: ['waiting', 'assigned'] },
  });

  return res.json({
    calls: {
      today: callsToday,
      thisWeek: callsThisWeek,
      last30Days: callsLast30,
      avgDurationSeconds: avgDuration,
      busiestHour: busiestHourLabel,
      byDay: callsByDay,
      topNumbers,
    },
    inquiries: {
      whatsappToday,
      whatsappThisWeek,
      whatsappLast30,
      internalChatsLast30,
      openInquiries,
    },
  });
}));

app.get('/api/calls', requireAuth, asyncRoute(async (req, res) => {
  const calls = await CallLog.find({ ownerId: req.userId }).sort({ startedAt: -1 }).limit(100).lean();
  return res.json(calls.map(({ _id, ownerId, __v, ...call }) => ({
    id: String(_id),
    direction: call.direction || 'outbound',
    mode: call.mode || 'live',
    ...call,
  })));
}));

app.post('/api/calls/demo', requireAuth, asyncRoute(async (req, res) => {
  const { to } = parse(z.object({ to: z.string().trim().min(1).max(64) }).strict(), req.body);
  const call = await CallLog.create({
    ownerId: req.userId,
    callSid: `DEMO-${new mongoose.Types.ObjectId()}`,
    from: 'Demo mode',
    to,
    direction: 'outbound',
    mode: 'demo',
    status: 'ringing',
    startedAt: new Date(),
  });
  return res.status(201).json({
    id: String(call.id),
    from: call.from,
    to: call.to,
    direction: call.direction,
    mode: call.mode,
    status: call.status,
    startedAt: call.startedAt,
    answeredAt: call.answeredAt,
    endedAt: call.endedAt,
    durationSeconds: call.durationSeconds,
  });
}));

app.patch('/api/calls/demo/:callId', requireAuth, asyncRoute(async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.callId)) return res.status(404).json({ error: 'Call not found' });
  const body = parse(z.object({
    status: z.enum(['in-progress', 'completed', 'canceled']),
    durationSeconds: z.number().int().min(0).optional(),
  }).strict(), req.body);
  const update = { status: body.status };
  if (body.status === 'in-progress') update.answeredAt = new Date();
  if (body.status === 'completed' || body.status === 'canceled') update.endedAt = new Date();
  if (body.durationSeconds !== undefined) update.durationSeconds = body.durationSeconds;
  const call = await CallLog.findOneAndUpdate(
    { _id: req.params.callId, ownerId: req.userId, mode: 'demo' },
    { $set: update },
    { new: true },
  ).select('_id status');
  if (!call) return res.status(404).json({ error: 'Call not found' });
  return res.json({ id: String(call.id), status: call.status });
}));

app.post('/api/calls/token', requireAuth, callLimiter, asyncRoute(async (req, res) => {
  requireTwilioConfig();
  const identity = req.userId;
  const token = new twilio.jwt.AccessToken(
    process.env.TWILIO_ACCOUNT_SID,
    process.env.TWILIO_API_KEY_SID,
    process.env.TWILIO_API_KEY_SECRET,
    { identity, ttl: 3600 },
  );
  token.addGrant(new twilio.jwt.AccessToken.VoiceGrant({
    outgoingApplicationSid: process.env.TWILIO_TWIML_APP_SID,
    incomingAllow: false,
  }));
  return res.json({ token: token.toJwt(), identity, expiresIn: 3600 });
}));

app.post('/api/calls/transfer', requireAuth, asyncRoute(async (req, res) => {
  requireTwilioConfig();
  const { callSid, destination } = parse(z.object({
    callSid: z.string().trim().min(1).max(64),
    destination: z.string().trim().regex(/^\+?[1-9]\d{7,14}$/, 'Invalid destination number'),
  }).strict(), req.body);
  // Look up the call log to confirm ownership
  const callLog = await CallLog.findOne({ callSid, ownerId: req.userId }).select('_id callSid status');
  if (!callLog) return res.status(404).json({ error: 'Call not found' });
  if (!callSid.startsWith('CA')) return res.status(400).json({ error: 'Invalid call SID for transfer' });

  const twilioClient = twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN);
  // Build a TwiML redirect that dials the new destination
  const twiml = new twilio.twiml.VoiceResponse();
  const dial = twiml.dial({ callerId: process.env.TWILIO_CALLER_ID });
  dial.number(destination);
  // Update the live call with a TwiML redirect
  await twilioClient.calls(callSid).update({ twiml: twiml.toString() });
  // Mark the original leg as transferred in the call log
  await CallLog.updateOne({ _id: callLog._id }, { $set: { status: 'completed', endedAt: new Date() } });
  return res.json({ success: true, transferredTo: destination });
}));

app.post('/webhooks/twilio/voice', asyncRoute(async (req, res) => {
  verifyTwilioRequest(req);
  const identity = String(req.body.From || '').replace(/^client:/, '');
  const destination = String(req.body.To || '');
  if (!mongoose.isValidObjectId(identity) || !/^\+[1-9]\d{7,14}$/.test(destination)) {
    return res.status(400).type('text/plain').send('Invalid call identity or destination');
  }
  const user = await User.findById(identity).select('_id');
  if (!user) return res.status(403).type('text/plain').send('Unknown caller');
  const callSid = String(req.body.CallSid || '');
  if (!callSid.startsWith('CA')) return res.status(400).type('text/plain').send('Invalid call SID');
  await CallLog.updateOne(
    { callSid },
    { $setOnInsert: { ownerId: user.id, callSid, from: process.env.TWILIO_CALLER_ID, to: destination, direction: 'outbound', mode: 'live', status: 'initiated', startedAt: new Date() } },
    { upsert: true },
  );
  const response = new twilio.twiml.VoiceResponse();
  const dial = response.dial({ callerId: process.env.TWILIO_CALLER_ID });
  dial.number({
    statusCallback: `${publicUrl}/webhooks/twilio/status`,
    statusCallbackMethod: 'POST',
    statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
  }, destination);
  return res.type('text/xml').send(response.toString());
}));

app.post('/webhooks/twilio/status', asyncRoute(async (req, res) => {
  verifyTwilioRequest(req);
  const callSid = String(req.body.ParentCallSid || req.body.CallSid || '');
  const status = String(req.body.CallStatus || '').toLowerCase();
  const allowedStatuses = new Set(['initiated', 'ringing', 'in-progress', 'completed', 'busy', 'failed', 'no-answer', 'canceled']);
  if (!callSid.startsWith('CA') || !allowedStatuses.has(status)) return res.sendStatus(204);
  const update = { status };
  if (status === 'in-progress') update.answeredAt = new Date();
  if (['completed', 'busy', 'failed', 'no-answer', 'canceled'].includes(status)) update.endedAt = new Date();
  if (/^\d+$/.test(String(req.body.CallDuration || ''))) update.durationSeconds = Number(req.body.CallDuration);
  await CallLog.updateOne({ callSid }, { $set: update });
  return res.sendStatus(204);
}));

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = Number(error.status) || (error.code === 11000 ? 409 : 500);
  if (status >= 500) console.error(error);
  return res.status(status).json({ error: status >= 500 ? 'Unexpected server error' : error.message });
});

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10_000 });
app.listen(port, '0.0.0.0', () => console.log(`Relay API listening on port ${port}`));