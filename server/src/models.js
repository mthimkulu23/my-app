import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  displayName: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: false, select: false },
  authProvider: { type: String, enum: ['local', 'google'], default: 'local' },
  googleId: { type: String, unique: true, sparse: true },
  role: { type: String, enum: ['customer', 'agent', 'supervisor'], default: 'customer', required: true },
  agentId: { type: String, unique: true, sparse: true, trim: true },
  presence: {
    online: { type: Boolean, default: false },
    lastSeenAt: { type: Date, default: null },
  },
}, { timestamps: true });

const conversationSchema = new mongoose.Schema({
  participantIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  participantKey: { type: String, required: true, unique: true },
  channel: { type: String, enum: ['internal', 'whatsapp'], default: 'internal', required: true },
  externalContact: {
    id: { type: String, default: null },
    displayName: { type: String, default: null },
  },
  lastMessageText: { type: String, default: '' },
  lastMessageAt: { type: Date, default: null },
  lastSenderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  lastSenderName: { type: String, default: '' },
  lastReadAt: { type: Map, of: Date, default: () => new Map() },
  lastInboundAt: { type: Date, default: null },
  queueName: { type: String, default: '', trim: true },
  ticketId: { type: Number, unique: true, sparse: true },
  subject: { type: String, default: '', trim: true, maxlength: 160 },
  status: { type: String, enum: ['waiting', 'assigned', 'closed'], default: 'waiting' },
  assignedAgentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

const attachmentSchema = new mongoose.Schema({
  url: { type: String, required: true },
  fileName: { type: String, default: 'attachment' },
  fileType: { type: String, default: 'application/octet-stream' },
  fileSize: { type: Number, default: 0 },
}, { _id: false });

const messageSchema = new mongoose.Schema({
  conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true, index: true },
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  senderName: { type: String, required: true, maxlength: 80 },
  direction: { type: String, enum: ['internal', 'inbound', 'outbound', 'system'], default: 'internal', required: true },
  isPrivate: { type: Boolean, default: false },
  providerMessageId: { type: String, unique: true, sparse: true },
  text: { type: String, default: '', maxlength: 4000 },
  attachment: { type: attachmentSchema, default: null },
  isDeleted: { type: Boolean, default: false },
  isEdited: { type: Boolean, default: false },
  editedAt: { type: Date, default: null },
}, { timestamps: true });

const callLogSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  callSid: { type: String, required: true, unique: true },
  from: { type: String, required: true },
  to: { type: String, required: true },
  direction: { type: String, enum: ['inbound', 'outbound'], default: 'outbound', required: true },
  mode: { type: String, enum: ['live', 'demo'], default: 'live', required: true },
  status: {
    type: String,
    enum: ['initiated', 'ringing', 'in-progress', 'completed', 'busy', 'failed', 'no-answer', 'canceled'],
    default: 'initiated',
  },
  startedAt: { type: Date, required: true, default: Date.now },
  answeredAt: { type: Date, default: null },
  endedAt: { type: Date, default: null },
  durationSeconds: { type: Number, default: 0 },
  transferredTo: { type: String, default: null },
  transferredBy: { type: String, default: null },
}, { timestamps: true });

export const User = mongoose.model('User', userSchema);
export const Conversation = mongoose.model('Conversation', conversationSchema);
export const Message = mongoose.model('Message', messageSchema);
export const CallLog = mongoose.model('CallLog', callLogSchema);

const agentShiftSchema = new mongoose.Schema({
  agentId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  agentName: { type: String, required: true },
  email: { type: String, required: true },
  loginAt: { type: Date, required: true, default: Date.now },
  logoutAt: { type: Date, default: null },
  durationMinutes: { type: Number, default: 0 },
  status: { type: String, enum: ['active', 'completed'], default: 'active' },
}, { timestamps: true });

export const AgentShift = mongoose.model('AgentShift', agentShiftSchema);

const queueSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true, trim: true, maxlength: 80 },
  description: { type: String, default: '', trim: true, maxlength: 200 },
  strategy: {
    type: String,
    enum: ['Ring All', 'Round Robin', 'Least Recent', 'Callback'],
    default: 'Ring All',
  },
  agentIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
}, { timestamps: true });

export const Queue = mongoose.model('Queue', queueSchema);

const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, required: true, default: 1000 },
});

export const Counter = mongoose.model('Counter', counterSchema);

const agentNoteSchema = new mongoose.Schema({
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  authorName: { type: String, required: true, trim: true },
  text: { type: String, required: true, trim: true, maxlength: 1000 },
  visibility: { type: String, enum: ['personal', 'team'], default: 'team' },
}, { timestamps: true });

export const AgentNote = mongoose.model('AgentNote', agentNoteSchema);

const bannedCustomerSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, default: '', trim: true, maxlength: 254 },
  customerId: { type: String, default: '', trim: true, maxlength: 80 },
  ipAddress: { type: String, default: '', trim: true, maxlength: 64 },
  startDate: { type: Date, required: true, default: Date.now },
  endDate: { type: Date, default: null },
  reason: { type: String, default: '', trim: true, maxlength: 300 },
  bannedById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  bannedByName: { type: String, required: true, trim: true },
}, { timestamps: true });

export const BannedCustomer = mongoose.model('BannedCustomer', bannedCustomerSchema);

const cannedResponseSchema = new mongoose.Schema({
  shortcut: { type: String, required: true, trim: true, maxlength: 40 },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  body: { type: String, required: true, trim: true, maxlength: 2000 },
  createdById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  createdByName: { type: String, required: true, trim: true },
}, { timestamps: true });

export const CannedResponse = mongoose.model('CannedResponse', cannedResponseSchema);

const whatsappTemplateSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  category: { type: String, enum: ['Utility', 'Support', 'Marketing'], default: 'Utility' },
  language: { type: String, default: 'en', trim: true, maxlength: 20 },
  body: { type: String, required: true, trim: true, maxlength: 2000 },
  createdById: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
}, { timestamps: true });

export const WhatsAppTemplate = mongoose.model('WhatsAppTemplate', whatsappTemplateSchema);

const userSettingsSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  desktopNotifications: { type: Boolean, default: true },
  soundAlerts: { type: Boolean, default: true },
  autoAnswer: { type: Boolean, default: false },
  ringtone: { type: String, default: 'Classic Ring', trim: true },
  voiceAlertOnQueueWait: { type: Boolean, default: true },
  emailSignature: { type: String, default: '', trim: true, maxlength: 1000 },
}, { timestamps: true });

export const UserSettings = mongoose.model('UserSettings', userSettingsSchema);