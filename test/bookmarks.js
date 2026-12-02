// Unit tests for the bookmarks manager logic (pure, no Electron): node test/bookmarks.js
const B = require('../src/main/bookmarks');
let pass = 0, fail = 0;
const check = (n, ok) => { if (ok) { pass++; console.log('PASS ' + n); } else { fail++; console.log('FAIL ' + n); } };

// sanitize
const dirty = [{ url: 'https://a.com', title: 'A' }, { url: 'https://a.com', title: 'dup' }, { url: 'javascript:alert(1)', title: 'x' }, { url: 'file:///etc/passwd', title: 'f' }, null, 5, { url: 'http://b.com' }, { url: 'https://c.com', title: 7 }];
const clean = B.sanitize(dirty);
check('sanitize keeps only http(s), first duplicate wins', clean.length === 3 && clean[0].title === 'A');
check('sanitize fixes missing/non-string titles', clean[1].title === '' && clean[2].title === '');
check('sanitize of non-array is empty', B.sanitize(undefined).length === 0 && B.sanitize('x').length === 0);
check('sanitize truncates long titles', B.sanitize([{ url: 'https://a.com', title: 'x'.repeat(1000) }])[0].title.length === 300);
check('sanitize rejects absurdly long URLs', B.sanitize([{ url: 'https://a.com/' + 'x'.repeat(3000), title: '' }]).length === 0);
check('isWeb', B.isWeb('https://a.com') && B.isWeb('HTTP://a.com') && !B.isWeb('view-source:https://a.com') && !B.isWeb(null));

// rename / remove / search
const list = [{ url: 'https://news.example.com/a', title: 'Daily News' }, { url: 'https://cats.org', title: 'Cat pictures' }, { url: 'https://example.net/shop', title: '' }];
check('rename changes the title', B.rename(list, 'https://cats.org', '  Cute cats ') && list[1].title === 'Cute cats');
check('rename of unknown url or bad title fails', !B.rename(list, 'https://nope.com', 'x') && !B.rename(list, 'https://cats.org', 5));
check('search matches title, case-insensitive', B.search(list, 'NEWS').length === 1);
check('search matches url', B.search(list, 'example').length === 2);
check('empty search returns all (as a copy)', B.search(list, '  ').length === 3 && B.search(list, '') !== list);
check('search with no match is empty', B.search(list, 'zzz').length === 0);
check('remove deletes by url', B.remove(list, 'https://cats.org') && list.length === 2 && !B.remove(list, 'https://cats.org'));

// export
const tricky = [{ url: 'https://a.com/?x=1&y=2', title: 'A <b>"quoted"</b> & more' }, { url: 'https://b.com', title: '' }, { url: 'javascript:alert(1)', title: 'evil' }];
const html = B.toHtml(tricky, 1700000000000);
check('export has the Netscape header', html.startsWith('<!DOCTYPE NETSCAPE-Bookmark-file-1>'));
check('export escapes markup and quotes', html.includes('A &lt;b&gt;&quot;quoted&quot;&lt;/b&gt; &amp; more') && html.includes('href'.toUpperCase() + '="https://a.com/?x=1&amp;y=2"'));
check('export skips non-web entries', !html.includes('javascript') && (html.match(/<A /g) || []).length === 2);
check('export uses URL as title when empty', html.includes('>https://b.com</A>'));
check('export has a timestamp', html.includes('ADD_DATE="1700000000"'));

// import
const back = B.parseHtml(html);
check('round trip keeps urls and titles', back.length === 2 && back[0].url === 'https://a.com/?x=1&y=2' && back[0].title === 'A <b>"quoted"</b> & more');
check('round trip: url-as-title becomes empty title', back[1].url === 'https://b.com' && back[1].title === '');
const chrome = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3 ADD_DATE="1">Folder</H3><DL><p>
<DT><A HREF="https://one.com/" ADD_DATE="1" ICON="data:image/png;base64,AAAA">One <i>site</i></A>
<DT><a href='https://two.com/x?a=1&amp;b=2'>
   Two
   line </a>
<DT><A HREF="javascript:alert(1)">bad</A><DT><A HREF="file:///c:/x">file</A><DT><A HREF="ftp://x.com">ftp</A><DT><A HREF="">empty</A>
</DL><p></DL><p>`;
const imp = B.parseHtml(chrome);
check('import reads Chrome/Firefox style files incl. folders', imp.length === 2 && imp[0].url === 'https://one.com/');
check('import strips tags and collapses whitespace in titles', imp[0].title === 'One site' && imp[1].title === 'Two line');
check('import decodes entities in urls (single quotes too)', imp[1].url === 'https://two.com/x?a=1&b=2');
check('import drops javascript:, file:, ftp: and empty links', !imp.some(b => !/^https?:/.test(b.url)));
check('import of garbage is empty', B.parseHtml('hello').length === 0 && B.parseHtml(null).length === 0 && B.parseHtml(42).length === 0);
check('import does not hang on pathological input', (() => { const t = Date.now(); B.parseHtml('<a href="https://x.com">' + '<a '.repeat(20000)); return Date.now() - t < 2000; })());

// merge
const mine = [{ url: 'https://one.com/', title: 'Mine' }];
check('merge adds only new urls and keeps my titles', B.merge(mine, imp) === 1 && mine.length === 2 && mine[0].title === 'Mine');
check('merge twice adds nothing', B.merge(mine, imp) === 0);
const big = Array.from({ length: B.MAX }, (_, i) => ({ url: 'https://h' + i + '.com', title: '' }));
check('merge respects the cap', B.merge(big, [{ url: 'https://extra.com', title: '' }]) === 0 && big.length === B.MAX);

console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
