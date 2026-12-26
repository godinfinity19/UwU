/** At most `atOnce` of the tasks given run at a time; the others wait their turn, in the order they came. */
export function turns(atOnce: number): <T>(task: () => Promise<T>) => Promise<T> {
  let running = 0
  const waiting: (() => void)[] = []

  return async (task) => {
    if (running >= atOnce) await new Promise<void>((go) => waiting.push(go))
    else running += 1
    try {
      return await task()
    } finally {
      // the turn is handed on as it is, so nobody arriving in between takes it
      const next = waiting.shift()
      if (next) next()
      else running -= 1
    }
  }
}
