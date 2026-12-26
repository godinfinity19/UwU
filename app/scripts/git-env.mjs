/**
 * The environment for a program that has git work somewhere else, without the variables of git's own. A hook sets them,
 * and with them every git call names the repository the hook runs for, wherever it is made: a test that makes a
 * repository of its own then commits on the writer's branch.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {Record<string, string | undefined>}
 */
export const withoutGit = (env) => Object.fromEntries(Object.entries(env).filter(([name]) => !/^GIT_/i.test(name)))
