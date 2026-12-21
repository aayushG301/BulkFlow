const { ZodError } = require("zod");
const mongoose = require("mongoose");
const cfg = require("./config");

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const httpError = (status, message) => new HttpError(status, message);

const ok = (res, data, message = "OK", status = 200) =>
  res.status(status).json({ success: true, message, data });

// Pagination helper shared by every list endpoint
const paging = (q, defSize = 20) => {
  const page = Math.max(parseInt(q.page) || 1, 1);
  const limit = Math.min(
    Math.max(parseInt(q.pageSize ?? q.limit) || defSize, 1),
    100,
  );
  return { page, limit, skip: (page - 1) * limit };
};
const pageMeta = ({ page, limit }, total) => {
  const totalPages = Math.ceil(total / limit);
  return {
    page,
    limit,
    total,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
};

const isId = (v) => mongoose.isValidObjectId(v);
const needId = (v, label = "id") => {
  if (!isId(v)) throw httpError(400, `Invalid ${label}`);
  return v;
};

// Tiny in-memory rate limiter (per IP) for credential endpoints
const rateLimit = (max, windowMs) => {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip;
    const rec = hits.get(key);
    if (!rec || rec.reset < now) hits.set(key, { n: 1, reset: now + windowMs });
    else if (++rec.n > max)
      return next(
        httpError(429, "Too many attempts, please try again shortly"),
      );
    if (hits.size > 5000)
      for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    next();
  };
};

const notFound = (req, res, next) => next(httpError(404, "Route not found"));

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  let status = err.status || 500;
  let message = status < 500 ? err.message : "Internal server error";
  let errors;

  if (err instanceof ZodError) {
    status = 400;
    message = "Validation failed";
    errors = err.issues.map((i) => ({
      field: i.path.join("."),
      message: i.message,
    }));
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400;
    message = `Invalid ${err.path}`;
  } else if (err.code === 11000) {
    status = 409;
    message = `Already exists (${Object.keys(err.keyPattern || {}).join(", ") || "duplicate value"})`;
  } else if (err.name === "MulterError") {
    status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    message =
      err.code === "LIMIT_FILE_SIZE"
        ? "File is too large (max 25 MB)"
        : err.message;
  } else if (err.type === "entity.parse.failed") {
    status = 400;
    message = "Invalid JSON payload";
  }

  if (status >= 500 && cfg.NODE_ENV !== "test")
    console.error(`[${req.method} ${req.originalUrl}]`, err);
  res
    .status(status)
    .json({ success: false, message, ...(errors && { errors }) });
};

module.exports = {
  HttpError,
  httpError,
  ok,
  paging,
  pageMeta,
  isId,
  needId,
  rateLimit,
  notFound,
  errorHandler,
};
