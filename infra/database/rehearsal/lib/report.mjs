// What the rehearsal measured: one line a check, the time each step took, and whether all of it held.
export function createReport() {
  const failures = []
  const times = []
  return {
    ok(condition, words) {
      console.log(`${condition ? 'ok  ' : 'FAIL'} ${words}`)
      if (!condition) failures.push(words)
      return condition
    },
    note: (words) => console.log(`     ${words}`),
    async step(name, work) {
      console.log(`\n== ${name}`)
      const began = Date.now()
      try {
        await work()
      } catch (error) {
        this.ok(false, `${name} stopped: ${error.message}`)
        throw error
      } finally {
        times.push([name, ((Date.now() - began) / 1000).toFixed(1)])
      }
    },
    summary() {
      console.log('\n== time')
      for (const [name, seconds] of times) console.log(`${seconds.padStart(6)} s  ${name}`)
      console.log(failures.length ? `\nRED: ${failures.length} failed\n${failures.join('\n')}` : '\nGREEN')
      return failures.length === 0
    },
  }
}
