// Обёртка над fetch для REST API: JSON в обе стороны, cookie сессии,
// ошибка сервера {error} превращается в исключение с понятным сообщением.

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export async function request(method, path, body) {
  const options = { method, credentials: "same-origin", headers: { Accept: "application/json" } };
  if (body !== undefined) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch("/api" + path, options);
  } catch {
    throw new ApiError("Нет связи с сервером", 0);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    // Пустое или не-JSON тело: для успешного ответа это не ошибка.
  }
  if (!res.ok) throw new ApiError(data?.error || `Ошибка сервера (${res.status})`, res.status);
  return data;
}

export const get = (path) => request("GET", path);
export const post = (path, body = {}) => request("POST", path, body);
export const patch = (path, body) => request("PATCH", path, body);

/** Строка запроса из объекта; пустые значения пропускаются. */
export function query(params) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") q.set(k, v);
  const s = q.toString();
  return s ? "?" + s : "";
}
