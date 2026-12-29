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
import { AgentShift, CallLog, Conversation, Message, Queue, User } from './models.js';

const app = express();
const port = Number(process.env.PORT || 4000);
const jwtSecret = process.env.JWT_SECRET;
const publicUrl = process.env.PUBLIC_URL?.replace(/\/$/, '');
const allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').map((origin) => origin.trim()).filter(Boolean);
const agentEmails = new Set((process.env.AGENT_EMAILS || '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean));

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
        const conversation = await Conversation.findOneAndUpdate(
          { participantKey },
          {
            $set: { channel: 'whatsapp', externalContact: { id: externalId, displayName: contactName } },
            $setOnInsert: { participantIds: [], participantKey },
          },
          { new: true, upsert: true, setDefaultsOnInsert: true },
        );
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
  const user = await User.create({
    displayName: body.displayName,
    email,
    passwordHash: await bcrypt.hash(body.password, 12),
    role: 'agent',
    presence: { online: false, lastSeenAt: null },
  });
  return res.status(201).json({ user: { id: user.id, displayName: user.displayName, email: user.email, role: user.role } });
}));

app.post('/auth/login', authLimiter, asyncRoute(async (req, res) => {
  const body = parse(z.object({ email: z.email().max(254), password: z.string().min(1).max(128) }).strict(), req.body);
  const user = await User.findOne({ email: body.email.toLowerCase() }).select('+passwordHash');
  if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
    return res.status(401).json({ error: 'Email or password is incorrect' });
  }
  user.role = 'agent';
  user.presence = { online: true, lastSeenAt: new Date() };
  await user.save();

  if (user.role === 'agent') {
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
    console.log(`[MANAGER NOTIFICATION] Agent logged in: ${user.displayName} (${user.email}) at ${new Date().toLocaleTimeString()}`);
  }

  return res.json({ token: issueSession(user), user: { id: user.id, displayName: user.displayName, email: user.email, role: user.role } });
}));

app.get('/api/me', requireAuth, asyncRoute(async (req, res) => {
  const user = await User.findById(req.userId).select('displayName email role');
  if (!user) return res.status(401).json({ error: 'Account no longer exists' });
  return res.json({ id: user.id, displayName: user.displayName, email: user.email, role: user.role });
}));

app.get('/api/agents', requireAuth, asyncRoute(async (req, res) => {
  const onlineSince = new Date(Date.now() - 90_000);
  const agents = await User.find({ role: 'agent' })
    .select('displayName presence.online presence.lastSeenAt').sort({ displayName: 1 }).lean();
  const directory = agents.map((agent) => {
    const lastSeenAt = agent.presence?.lastSeenAt ?? null;
    return {
      id: String(agent._id),
      displayName: agent.displayName,
      online: Boolean(agent.presence?.online && lastSeenAt && lastSeenAt >= onlineSince),
      lastSeenAt,
    };
  }).sort((left, right) => Number(right.online) - Number(left.online) || left.displayName.localeCompare(right.displayName));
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
  if (user && user.role === 'agent') {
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
  if (!user || user.role !== 'agent') {
    return res.status(403).json({ error: 'Only agents and managers can view shift logs' });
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
      role: 'agent',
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

app.get('/api/conversations', requireAuth, asyncRoute(async (req, res) => {
  const user = await User.findById(req.userId).select('role');
  if (!user) return res.status(401).json({ error: 'Account no longer exists' });
  const filter = user.role === 'agent'
    ? { $or: [{ participantIds: req.userId }, { channel: 'whatsapp' }] }
    : { participantIds: req.userId, channel: 'internal' };
  const conversations = await Conversation.find(filter)
    .sort({ lastMessageAt: -1, updatedAt: -1 })
    .populate('participantIds', 'displayName');

  return res.json(conversations.map((conversation) => {
    const userReadTime = conversation.lastReadAt?.get?.(String(req.userId)) || conversation.lastReadAt?.[String(req.userId)];
    const isOwnMessage = conversation.lastSenderId && String(conversation.lastSenderId) === String(req.userId);
    const hasUnread = Boolean(
      conversation.lastMessageAt &&
      !isOwnMessage &&
      (!userReadTime || new Date(userReadTime).getTime() < new Date(conversation.lastMessageAt).getTime())
    );
    return {
      id: conversation.id,
      participants: conversation.participantIds,
      channel: conversation.channel,
      contactName: conversation.externalContact?.displayName || null,
      contactAddress: conversation.externalContact?.id || null,
      lastMessageText: conversation.lastMessageText,
      lastMessageAt: conversation.lastMessageAt,
      lastSenderId: conversation.lastSenderId ? String(conversation.lastSenderId) : null,
      lastSenderName: conversation.lastSenderName || null,
      unread: hasUnread,
      unreadCount: hasUnread ? 1 : 0,
    };
  }));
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
  const access = user.role === 'agent'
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
    attachment: z.object({
      url: z.string().min(1).max(1000),
      fileName: z.string().max(255).optional().default('attachment'),
      fileType: z.string().max(100).optional().default('application/octet-stream'),
      fileSize: z.number().int().min(0).optional().default(0),
    }).optional().nullable(),
  }).strict(), req.body);

  const text = (body.text || '').trim();
  const attachment = body.attachment || null;
  if (!text && !attachment) {
    return res.status(400).json({ error: 'Cannot send an empty message' });
  }

  const sender = await User.findById(req.userId).select('displayName role');
  if (conversation.channel === 'whatsapp' && sender.role !== 'agent') {
    return res.status(403).json({ error: 'Only agents can reply to WhatsApp conversations' });
  }

  const providerMessageId = conversation.channel === 'whatsapp'
    ? await sendWhatsAppMessage(conversation, text, attachment)
    : undefined;

  const message = await Message.create({
    conversationId: conversation.id,
    senderId: req.userId,
    senderName: sender.displayName,
    direction: conversation.channel === 'whatsapp' ? 'outbound' : 'internal',
    providerMessageId,
    text,
    attachment,
  });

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
  conversation.lastReadAt ??= new Map();
  conversation.lastReadAt.set(String(req.userId), message.createdAt);
  await conversation.save();

  return res.status(201).json({
    id: message.id,
    senderId: req.userId,
    senderName: sender.displayName,
    direction: message.direction,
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

  // Calls owned by this agent in the last 30 days
  const recentCalls = await CallLog.find({
    ownerId: req.userId,
    startedAt: { $gte: startOf30Days },
  }).select('status direction mode startedAt durationSeconds to from').lean();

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