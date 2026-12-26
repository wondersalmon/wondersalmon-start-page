// Не даёт настоящей почте попасть в репозиторий.
//   node scripts/emails.mjs identity   от чьего имени будет следующий коммит
//   node scripts/emails.mjs            все коммиты и метки, все файлы в git
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

/** Адреса, за которыми нет ящика человека. */
const isMasked = (email) =>
  /@users\.noreply\.github\.com$|^(noreply|support)@github\.com$|^noreply@anthropic\.com$|@example\.(com|org)$|^git@/i.test(email);

export const findEmails = (text) =>
  (text.match(/[\w.+-]+@[a-z\d-]+(?:\.[a-z\d-]+)*\.[a-z]{2,}\b/gi) ?? []).filter((it) => !isMasked(it));

/** В журнале CI адрес тоже виден, поэтому целиком не печатаем. */
export const hide = (email) => email.replace(/^(.).*@.*$/, '$1…@…');

function checkIdentity() {
  return ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'].flatMap((name) =>
    findEmails(git('var', name)).map((email) => `${name}: ${hide(email)}`),
  );
}

function checkHistory() {
  const commits = git('log', '--all', '--format=%H%x1f%ae%x1f%ce%x1f%B%x1e').split('\x1e');
  const tags = git('for-each-ref', 'refs/tags', '--format=%(refname:short)%1f%(taggeremail)%1f%(contents)%1e').split('\x1e');
  return [...commits, ...tags].flatMap((record) => {
    const [name, ...fields] = record.trim().split('\x1f');
    return findEmails(fields.join('\n')).map((email) => `${name.slice(0, 12)}: ${hide(email)}`);
  });
}

function checkFiles() {
  return git('ls-files', '-z')
    .split('\0')
    // В package-lock.json и шрифтах бывают адреса их авторов.
    .filter((path) => path && path !== 'package-lock.json' && !/\.(ttf|otf|woff2?)$/i.test(path))
    .flatMap((path) => {
      let text;
      try {
        text = readFileSync(path, 'utf8');
      } catch {
        return []; // Удалён, но ещё не закоммичен.
      }
      return findEmails(text).map((email) => `${path}: ${hide(email)}`);
    });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.chdir(git('rev-parse', '--show-toplevel').trim());
  const isIdentity = process.argv[2] === 'identity';
  const found = [...new Set(isIdentity ? checkIdentity() : [...checkHistory(), ...checkFiles()])];
  if (found.length > 0) {
    console.error(`Настоящая почта вместо скрытой:\n${found.join('\n')}`);
    console.error('Скрытый адрес: https://github.com/settings/emails, затем git config user.email <адрес>');
    process.exitCode = 1;
  } else if (!isIdentity) console.log('Почты в коммитах, метках и файлах нет');
}
