/* Deterministic guardrails. They run in the service layer, so they hold for the MCP server,
   the REST API and the Genie agent alike: the LLM cannot talk its way past them. */
export * from './confirmation';
export * from './diet';
export * from './geo';
export * from './hours';
export * from './injection';
