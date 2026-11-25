/**
 * Serializa tarefas por chave. Duas respostas simultâneas para a mesma sessão rodam uma depois
 * da outra — a segunda enxerga o estado salvo pela primeira, em vez de sobrescrevê-lo.
 *
 * Vale para um único processo. Com várias instâncias, troque por lock distribuído ou controle
 * de versão otimista no repositório (ver spec do MVP, seção Concorrência).
 */
export class KeyedQueue {
  private readonly tails = new Map<string, Promise<unknown>>();

  run<T>(key: string, task: () => Promise<T>): Promise<T> {
    const previous = this.tails.get(key) ?? Promise.resolve();
    // Encadeia mesmo se a anterior falhou: erro de uma resposta não bloqueia as próximas.
    const current = previous.then(task, task);
    const tail = current.catch(() => undefined);
    this.tails.set(key, tail);
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return current;
  }

  /** Quantidade de chaves com tarefas pendentes (para testes e métricas). */
  get size(): number {
    return this.tails.size;
  }
}
