/** Torna `switch` sobre uniões discriminadas exaustivo em tempo de compilação. */
export function assertNever(value: never): never {
  throw new Error(`Caso não tratado: ${JSON.stringify(value)}`);
}
