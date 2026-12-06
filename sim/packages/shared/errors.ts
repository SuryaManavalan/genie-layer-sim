// HttpError carries an internal `reason` (logged) separately from the generic public body.
export class HttpError extends Error {
  constructor(public status: number, public reason: string, public detail?: Record<string, unknown>) {
    super(reason);
  }
}

const PUBLIC: Record<number, [string, string]> = {
  400: ["invalid_request", "The request is invalid."],
  401: ["unauthorized", "Authentication is required."],
  403: ["forbidden", "You do not have access to this resource."],
  404: ["not_found", "The resource was not found."],
  409: ["conflict", "The request conflicts with the current state."],
  410: ["gone", "The resource is no longer available."],
  422: ["invalid_request", "The request is invalid."],
  500: ["internal_error", "Something went wrong."],
  502: ["bad_gateway", "An upstream service failed."],
  503: ["unavailable", "The service is temporarily unavailable."],
  504: ["gateway_timeout", "An upstream service timed out."],
};

export function publicError(status: number, traceId?: string) {
  const [code, message] = PUBLIC[status] ?? PUBLIC[500];
  return { error: { code, message, traceId } };
}
