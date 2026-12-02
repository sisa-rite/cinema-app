import { findUserByEmail } from "../auth/auth.db.js";
import {
  AuthServiceError,
  hashPassword,
  validateRegistrationFields,
} from "../auth/auth.service.js";
import {
  findAdminCashier,
  findTheatre,
  insertAdminCashier,
  listAdminCashiers,
  updateAdminCashier,
} from "./adminCashiers.db.js";

const MAX_INTEGER_ID = 2_147_483_647;

export class AdminCashiersServiceError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

function validationError(fields) {
  return new AdminCashiersServiceError(
    400,
    "VALIDATION_ERROR",
    "Request validation failed.",
    { fields },
  );
}

function userNotFound() {
  return new AdminCashiersServiceError(
    404,
    "USER_NOT_FOUND",
    "The requested cashier was not found.",
  );
}

function parsePathId(value) {
  if (
    typeof value !== "string" ||
    !/^[1-9]\d*$/.test(value) ||
    !Number.isSafeInteger(Number(value)) ||
    Number(value) > MAX_INTEGER_ID
  ) {
    throw new AdminCashiersServiceError(
      400,
      "INVALID_ID",
      "User id must be a positive integer.",
    );
  }
  return Number(value);
}

function toCashier(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    theatreId: row.theatre_id,
    theatreName: row.theatre_name,
    active: row.active,
  };
}

async function validateTheatreId(value) {
  if (
    !Number.isInteger(value) ||
    value < 1 ||
    value > MAX_INTEGER_ID ||
    !(await findTheatre(value))
  ) {
    throw validationError({
      theatreId: "Must be an id of an existing theatre",
    });
  }
  return value;
}

export async function listCashiers() {
  return (await listAdminCashiers()).map(toCashier);
}

export async function createCashier(body) {
  const requestBody =
    body && typeof body === "object" && !Array.isArray(body) ? body : {};
  let fields;
  let invalidFields;
  try {
    fields = validateRegistrationFields(requestBody);
  } catch (error) {
    if (
      !(error instanceof AuthServiceError) ||
      error.code !== "VALIDATION_ERROR"
    ) {
      throw error;
    }
    invalidFields = error.details.fields;
  }

  let theatreId;
  try {
    theatreId = await validateTheatreId(requestBody.theatreId);
  } catch (error) {
    if (
      !(error instanceof AdminCashiersServiceError) ||
      error.code !== "VALIDATION_ERROR"
    ) {
      throw error;
    }
    invalidFields = { ...invalidFields, ...error.details.fields };
  }
  if (invalidFields) throw validationError(invalidFields);

  if (await findUserByEmail(fields.email)) {
    throw new AdminCashiersServiceError(
      409,
      "EMAIL_TAKEN",
      "An account with this e-mail already exists.",
    );
  }

  const passwordHash = await hashPassword(fields.password);
  let id;
  try {
    id = await insertAdminCashier({
      name: fields.name,
      email: fields.email,
      passwordHash,
      theatreId,
    });
  } catch (error) {
    if (error?.code === "23505") {
      throw new AdminCashiersServiceError(
        409,
        "EMAIL_TAKEN",
        "An account with this e-mail already exists.",
      );
    }
    throw error;
  }

  return toCashier(await findAdminCashier(id));
}

export async function updateCashier(pathId, body) {
  const id = parsePathId(pathId);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw validationError({ body: "Must be an object" });
  }
  if (Object.keys(body).length === 0) {
    throw validationError({ body: "At least one field must be provided" });
  }

  const registrationFields = {};
  for (const field of ["name", "password"]) {
    if (Object.hasOwn(body, field)) registrationFields[field] = body[field];
  }
  const changes = validateRegistrationFields(registrationFields, {
    partial: true,
  });
  if (Object.hasOwn(body, "theatreId")) {
    changes.theatreId = await validateTheatreId(body.theatreId);
  }
  if (Object.hasOwn(body, "active")) {
    if (typeof body.active !== "boolean") {
      throw validationError({ active: "Must be a boolean" });
    }
    changes.active = body.active;
  }
  if (Object.hasOwn(changes, "password")) {
    changes.passwordHash = await hashPassword(changes.password);
    delete changes.password;
  }

  let cashier;
  if (Object.keys(changes).length > 0) {
    if (await updateAdminCashier(id, changes)) {
      cashier = await findAdminCashier(id);
    }
  } else {
    cashier = await findAdminCashier(id);
  }
  if (!cashier) throw userNotFound();
  return toCashier(cashier);
}
