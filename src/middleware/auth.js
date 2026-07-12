const { getAuth } = require("@clerk/express");

const { createHttpError } = require("../utils/http-error");

function getBearerToken(req) {
  const authorization = req.get("authorization")?.trim();

  if (!authorization) {
    return null;
  }

  const match = authorization.match(/^Bearer\s+(.+)$/i);

  return match?.[1]?.trim() || null;
}

function requireBearerAuthorization(req, res, next) {
  if (!getBearerToken(req)) {
    next(createHttpError(401, "Authorization bearer token is required."));
    return;
  }

  next();
}

function requireAccount(req, res, next) {
  const auth = getAuth(req);

  if (!auth.isAuthenticated || !auth.userId) {
    next(createHttpError(401, "Invalid or expired authentication token."));
    return;
  }

  req.accountId = auth.userId;
  req.authContext = {
    userId: auth.userId,
    sessionId: auth.sessionId || null,
  };

  next();
}

module.exports = {
  requireAccount,
  requireBearerAuthorization,
};
