/** An expected, user-facing failure. Tools return it as {error:{code,message}} instead of throwing. */
export class ToolError extends Error {
  constructor(public code: string, message: string, public extra: Record<string, any> = {}) {
    super(message);
  }
}
