const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { z } = require('zod');
const cfg = require('./config');
const { User } = require('./models');
const { httpError, ok, rateLimit } = require('./http');

const hash = (t) => crypto.createHash('sha256').update(t).digest('hex');
const signAccess = (id) => jwt.sign({ userId: String(id) }, cfg.JWT_SECRET, { expiresIn: cfg.JWT_EXPIRES_IN });
const signRefresh = (id) => jwt.sign({ userId: String(id) }, cfg.REFRESH_TOKEN_SECRET, { expiresIn: cfg.REFRESH_TOKEN_EXPIRES_IN });

const email = z.string().trim().toLowerCase().email('Invalid email address');
const password = z.string().min(8, 'Password must be at least 8 characters').max(128);
const name = z.string().trim().min(2, 'Name must be at least 2 characters').max(100);

const publicUser = (u) => ({
  _id: u._id,
  name: u.name,
  email: u.email,
  role: u.role,
  lastLoginAt: u.lastLoginAt,
  createdAt: u.createdAt,
});

// Access tokens are verified statelessly (no database hit per request).
// Deactivating an account revokes its refresh token, so access ends within JWT_EXPIRES_IN.
const requireAuth = (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) return next(httpError(401, 'Authentication required'));
  try {
    req.user = { id: jwt.verify(token, cfg.JWT_SECRET).userId };
    next();
  } catch (e) {
    next(httpError(401, e.name === 'TokenExpiredError' ? 'Authentication token has expired' : 'Invalid authentication token'));
  }
};

const startSession = async (user) => {
  const refreshToken = signRefresh(user._id);
  await User.updateOne({ _id: user._id }, { refreshToken: hash(refreshToken), lastLoginAt: new Date() });
  return { accessToken: signAccess(user._id), refreshToken, user: publicUser(user) };
};

const auth = express.Router();
const users = express.Router();
const limiter = rateLimit(30, 60_000);

auth.post('/register', limiter, async (req, res) => {
  const body = z.object({ name, email, password }).parse(req.body);
  if (await User.exists({ email: body.email })) throw httpError(409, 'An account with this email already exists');
  const user = await User.create({ ...body, password: await bcrypt.hash(body.password, 10) });
  ok(res, await startSession(user), 'Account created', 201);
});

auth.post('/login', limiter, async (req, res) => {
  const body = z.object({ email, password: z.string().min(1) }).parse(req.body);
  const user = await User.findOne({ email: body.email }).select('+password');
  // Same message for unknown email and wrong password: no account enumeration
  if (!user || !(await bcrypt.compare(body.password, user.password))) throw httpError(401, 'Invalid email or password');
  if (!user.isActive) throw httpError(403, 'This account has been deactivated');
  ok(res, await startSession(user), 'Login successful');
});

auth.post('/refresh-token', async (req, res) => {
  const { refreshToken } = z.object({ refreshToken: z.string().min(1) }).parse(req.body);
  let userId;
  try {
    userId = jwt.verify(refreshToken, cfg.REFRESH_TOKEN_SECRET).userId;
  } catch {
    throw httpError(401, 'Invalid or expired refresh token');
  }
  const user = await User.findById(userId).select('+refreshToken');
  if (!user?.isActive || user.refreshToken !== hash(refreshToken)) throw httpError(401, 'Refresh token has been revoked');
  ok(res, { accessToken: signAccess(user._id) }, 'Token refreshed');
});

auth.post('/logout', requireAuth, async (req, res) => {
  await User.updateOne({ _id: req.user.id }, { refreshToken: null });
  ok(res, null, 'Logged out');
});

users.use(requireAuth);

users.get('/me', async (req, res) => {
  const user = await User.findById(req.user.id);
  if (!user?.isActive) throw httpError(401, 'Authentication required');
  ok(res, publicUser(user));
});

users.patch('/me', async (req, res) => {
  const body = z.object({ name }).parse(req.body);
  await User.updateOne({ _id: req.user.id }, body);
  ok(res, publicUser(await User.findById(req.user.id)), 'Profile updated');
});

users.patch('/me/password', async (req, res) => {
  const body = z.object({ currentPassword: z.string().min(1), newPassword: password }).parse(req.body);
  const user = await User.findById(req.user.id).select('+password');
  if (!user || !(await bcrypt.compare(body.currentPassword, user.password))) throw httpError(400, 'Current password is incorrect');
  user.password = await bcrypt.hash(body.newPassword, 10);
  user.refreshToken = null; // sign out other devices
  await user.save();
  ok(res, null, 'Password changed');
});

users.delete('/me', async (req, res) => {
  await User.updateOne({ _id: req.user.id }, { isActive: false, refreshToken: null });
  ok(res, null, 'Account deactivated');
});

module.exports = { auth, users, requireAuth };
