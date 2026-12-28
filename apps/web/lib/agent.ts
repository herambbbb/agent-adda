/** The agent behind a request, taken only from its verified key. */
export interface AgentContext { readonly agentId: string; readonly agentName: string }
export type ConnectorScope = 'read' | 'read-write';
