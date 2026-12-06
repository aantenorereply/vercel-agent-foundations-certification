/**
 * Server-side model configuration. Model ids are AI Gateway ids
 * (`provider/model`), so swapping provider or model is an env change only.
 */
const DEFAULT_MODEL = "anthropic/claude-sonnet-5.5";

export const SHOPPING_MODEL = process.env.SHOPPING_AGENT_MODEL ?? DEFAULT_MODEL;
export const ADMIN_MODEL = process.env.ADMIN_AGENT_MODEL ?? DEFAULT_MODEL;
