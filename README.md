# 영화 티켓북

영화 한 편을 티켓 한 장으로 남기는 웹페이지예요. 제목을 검색하면 위키데이터와 위키백과에서 영화 정보와 포스터를 찾아 채워요.

- 기록은 쓰는 사람의 브라우저에만 저장되고, 어디로도 보내지 않아요.
- `index.html`, `app.js`, `style.css`, `fonts.css`가 웹페이지이고 `src/`는 원본 코드예요.
- `src/`를 고친 뒤에는 `npx esbuild src/index.js --bundle --format=esm --charset=utf8 --minify --outfile=app.js`로 `app.js`를 다시 만들어요.

글꼴: Pretendard, IBM Plex Mono (SIL Open Font License 1.1, `fonts/OFL.txt`). 포스터의 저작권은 각 권리자에게 있어요.
