export type Variables = Readonly<Record<string, string>>;

const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

/**
 * Substitui `{{nome}}` pelo valor da variável. Variável ausente vira string vazia.
 * Não avalia expressões — só nomes — de propósito (fluxo é dado, não código).
 * `encode` é aplicado a cada valor substituído (não ao template): use `encodeURIComponent` em URLs
 * para que uma resposta do usuário não altere caminho, query ou host.
 */
export function render(template: string, variables: Variables, encode: (value: string) => string = (value) => value): string {
  return template.replace(PLACEHOLDER, (_match, name: string) =>
    encode(Object.hasOwn(variables, name) ? (variables[name] ?? '') : ''),
  );
}

/** Renderiza recursivamente as strings dentro de um valor JSON (para corpos de webhook). */
export function renderDeep(value: unknown, variables: Variables): unknown {
  if (typeof value === 'string') return render(value, variables);
  if (Array.isArray(value)) return value.map((item) => renderDeep(item, variables));
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, renderDeep(item, variables)]));
  }
  return value;
}
