import {
  findCompanyRequest,
  findEligibleScreening,
  findTheatreByCity,
  insertCompanyRequest,
  listCompanyRequests,
  updateCompanyRequestStatus,
} from "./companyRequests.db.js";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_DATABASE_ID = 2_147_483_647;
const CITIES = ["oulu", "tampere"];

export class CompanyRequestsServiceError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    if (details) this.details = details;
  }
}

function validationError(fields) {
  return new CompanyRequestsServiceError(
    400,
    "VALIDATION_ERROR",
    "Request validation failed.",
    { fields },
  );
}

function serviceError(status, code, message) {
  return new CompanyRequestsServiceError(status, code, message);
}

function trimmedString(value) {
  return typeof value === "string" ? value.trim() : null;
}

function characterLength(value) {
  return Array.from(value).length;
}

function parsePositiveId(value) {
  return (
    Number.isSafeInteger(value) && value > 0 && value <= MAX_DATABASE_ID
  );
}

function validateCreateFields(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) body = {};
  const fields = {};
  const values = {};

  for (const field of ["name", "email", "phone"]) {
    const value = trimmedString(body[field]);
    if (!value) {
      fields[field] = "This field is required";
    } else {
      values[field] = value;
    }
  }

  if (values.name && characterLength(values.name) > 100) {
    fields.name = "Name must be at most 100 characters";
  }
  if (values.email && !EMAIL_PATTERN.test(values.email)) {
    fields.email = "Invalid e-mail address";
  }
  if (values.phone && !/^[0-9 +()\-]{6,20}$/.test(values.phone)) {
    fields.phone = "Phone must be 6–20 characters using digits, spaces, +, -, ( )";
  }

  const city = trimmedString(body.city)?.toLowerCase();
  if (!city) {
    fields.city = "This field is required";
  } else if (!CITIES.includes(city)) {
    fields.city = "Must be 'oulu' or 'tampere'";
  } else {
    values.city = city;
  }

  for (const field of ["purpose", "wish"]) {
    if (body[field] !== undefined && body[field] !== null) {
      const value = trimmedString(body[field]);
      const maxLength = field === "purpose" ? 500 : 1000;
      if (value === null) {
        fields[field] = "Must be a string";
      } else if (characterLength(value) > maxLength) {
        fields[field] = `Must be at most ${maxLength} characters`;
      } else {
        values[field] = value || null;
      }
    } else {
      values[field] = null;
    }
  }

  if (body.screeningId !== undefined && body.screeningId !== null) {
    if (!parsePositiveId(body.screeningId)) {
      fields.screeningId = "Must be a positive integer";
    } else {
      values.screeningId = body.screeningId;
    }
  } else {
    values.screeningId = null;
  }

  if (values.screeningId === null && values.wish === null) {
    fields.screeningId = "Provide a screeningId or a wish";
  }

  if (Object.keys(fields).length > 0) throw validationError(fields);
  values.email = values.email.toLowerCase();
  return values;
}

function parsePathId(value) {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) {
    throw serviceError(
      400,
      "INVALID_ID",
      "Company request id must be a positive integer.",
    );
  }
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id > MAX_DATABASE_ID) {
    throw serviceError(
      400,
      "INVALID_ID",
      "Company request id must be a positive integer.",
    );
  }
  return id;
}

function toCompanyRequest(row) {
  return {
    id: row.id,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
    handledAt: row.handled_at ? new Date(row.handled_at).toISOString() : null,
    theatre: {
      id: row.theatre_id,
      name: row.theatre_name,
      city: row.theatre_city,
    },
    name: row.name,
    email: row.email,
    phone: row.phone,
    purpose: row.purpose,
    wish: row.wish,
    screening:
      row.screening_id === null
        ? null
        : {
            id: row.screening_id,
            startsAt: new Date(row.starts_at).toISOString(),
            hall: { id: row.hall_id, name: row.hall_name },
            movie: { id: row.movie_id, title: row.movie_title },
          },
  };
}

export async function createCompanyRequest(body) {
  const values = validateCreateFields(body);
  const theatre = await findTheatreByCity(values.city);
  if (!theatre) throw validationError({ city: "Unknown theatre" });
  values.theatreId = theatre.id;
  if (
    values.screeningId !== null &&
    !(await findEligibleScreening(values.screeningId, values.theatreId))
  ) {
    throw validationError({
      screeningId: "Must be a published future screening at the selected theatre",
    });
  }

  const row = await insertCompanyRequest(values);
  return {
    id: row.id,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function getCompanyRequests() {
  return (await listCompanyRequests()).map(toCompanyRequest);
}

export async function updateCompanyRequest(pathId, body, adminId) {
  const id = parsePathId(pathId);
  const status = body?.status;
  if (status !== "new" && status !== "handled") {
    throw validationError({ status: "Must be 'new' or 'handled'" });
  }
  if (!(await updateCompanyRequestStatus(id, status, adminId))) {
    throw serviceError(
      404,
      "COMPANY_REQUEST_NOT_FOUND",
      "The requested company request was not found.",
    );
  }
  return toCompanyRequest(await findCompanyRequest(id));
}
