/**
 * Conventional Commits, z. B. `feat(web): add loan list` oder `fix(api): …`.
 * Scopes sind frei, üblich sind: web, api, db, domain, i18n, e2e, infra, docs, ci.
 */
export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'body-max-line-length': [0],
    'footer-max-line-length': [0],
  },
};
