/** One HTTP failure raised by the workbench routes, carrying the response status. */
export class WorkspaceHttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
