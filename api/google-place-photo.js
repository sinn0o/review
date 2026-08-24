// api/google-place-photo.js
// ============================================================================
// Vercel Function (zero-config). index.html의 인기 랭킹/맞춤 추천 카드가
// 가게 이름만으로 대표 사진을 하나 얻어올 때 호출한다.
//
// api/google-reviews.js와 달리 좌표가 없어도 동작한다 — 인기 랭킹은
// Postgres 함수(get_popular_places)가 "가게 이름 + 담긴 횟수"만 주기 때문에
// (user_id를 절대 보내지 않기 위한 설계) 좌표 기반 반경 제한을 걸 수 없다.
// 이름만으로 텍스트 검색하므로 동명이인 체인점이면 다른 지점 사진이 나올
// 수 있는데, 이건 index.html이 이름만으로 카카오를 재검색해 주소/카테고리를
// 보강하는 것과 동일한 트레이드오프로 이미 받아들인 것이다.
//
// 절차:
//  1) Places Text Search (New) — 필드마스크를 places.photos 하나로 최소화
//     (리뷰 모달용 Enterprise+Atmosphere 필드는 요청하지 않아 비용을 아낀다)
//  2) 첫 결과에 사진이 있으면 Photo Media (New)를 skipHttpRedirect=true로
//     호출해 photoUri(서명된 googleusercontent.com URL, 우리 API 키가 전혀
//     들어있지 않음)를 받는다
//  3) { photoUri: string|null }만 돌려준다 — 사진이 없는 것도 정상 케이스라
//     에러로 취급하지 않는다
// ============================================================================

const PHOTO_MAX_WIDTH_PX = 800;

module.exports = async (req, res) => {
  const GOOGLE_PLACES_API_KEY = process.env.GOOGLE_PLACES_API_KEY;
  if (!GOOGLE_PLACES_API_KEY) {
    res.status(500).json({ error: 'GOOGLE_PLACES_API_KEY가 Vercel 환경변수에 설정되지 않았습니다.' });
    return;
  }

  const { name } = req.query || {};
  if (!name) {
    res.status(400).json({ error: 'name이 필요합니다.' });
    return;
  }

  try {
    const searchRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': GOOGLE_PLACES_API_KEY,
        'X-Goog-FieldMask': 'places.photos', // 사진 참조 하나만 — 비용 최소화
      },
      body: JSON.stringify({
        textQuery: String(name),
        languageCode: 'ko',
        pageSize: 1,
      }),
    });
    const searchData = await searchRes.json();
    if (!searchRes.ok) {
      res.status(searchRes.status).json(searchData);
      return;
    }

    const photoName = searchData
      && searchData.places
      && searchData.places[0]
      && searchData.places[0].photos
      && searchData.places[0].photos[0]
      && searchData.places[0].photos[0].name;

    if (!photoName) {
      res.status(200).json({ photoUri: null }); // 사진 없음 — 정상적인 "없음" 응답
      return;
    }

    const mediaUrl = `https://places.googleapis.com/v1/${photoName}/media`
      + `?maxWidthPx=${PHOTO_MAX_WIDTH_PX}&skipHttpRedirect=true&key=${GOOGLE_PLACES_API_KEY}`;
    const mediaRes = await fetch(mediaUrl);
    const mediaData = await mediaRes.json();
    if (!mediaRes.ok) {
      res.status(200).json({ photoUri: null }); // 미디어 조회 실패도 카드가 깨지지 않게 "없음"으로 처리
      return;
    }

    res.status(200).json({ photoUri: mediaData.photoUri || null });
  } catch (err) {
    res.status(502).json({ error: 'Google Places API 호출에 실패했습니다.', detail: String(err && err.message || err) });
  }
};
