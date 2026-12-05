export const TEST_SECRET = 'test-secret-for-tests-32-chars!!'

export function makeTestEnv(db?: D1Database) {
  if (db) {
    return { DB: db, BETTER_AUTH_SECRET: TEST_SECRET }
  }
  return { BETTER_AUTH_SECRET: TEST_SECRET }
}
