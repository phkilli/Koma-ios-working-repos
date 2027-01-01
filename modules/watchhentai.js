/**
 * KomaJS Anime Source: Watchhentai (v1.1.0)
 * Runtime: Apple JavaScriptCore (ES2020, no Node.js or browser DOM globals).
 * Bridge: komaFetch(url, options) -> Promise<{ status, ok, headers, body, finalUrl }>
 * Exports: search, getEpisodes, getStream, getCategories, getFilters, browse, getDetails
 */

var WH_BASE = "https://watchhentai.net";
var WH_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";

var CONFIG = {
  id: "watchhentai",
  name: "Watchhentai",
  mediaType: "anime",
  version: "1.1.0",
  lang: "en",
  isNsfw: true,
  audioModes: ["sub", "dub"],
  baseUrl: WH_BASE,
  defaultHeaders: {
    "User-Agent": WH_UA,
    "Referer": WH_BASE + "/",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
  }
};

function _decodeEntities(raw) {
  return String(raw || "")
    .replace(/&amp;/gi, "&")
    .replace(/&#038;/g, "&")
    .replace(/&#38;/g, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#039;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&#8217;/g, "\u2019")
    .replace(/&#8211;/g, "\u2013")
    .replace(/&#8220;/g, "\u201c")
    .replace(/&#8221;/g, "\u201d")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, function (_, code) {
      var n = parseInt(code, 10);
      return Number.isFinite(n) ? String.fromCharCode(n) : "";
    });
}

function _stripTags(raw) {
  return _decodeEntities(String(raw || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).trim();
}

function _sanitizeUrl(raw, base) {
  var s = _decodeEntities(String(raw || "").replace(/\\\//g, "/")).trim();
  if (!s || s.indexOf("javascript:") === 0 || s.indexOf("data:") === 0 || s.charAt(0) === "#") {
    return "";
  }
  if (s.indexOf("//") === 0) {
    return "https:" + s;
  }
  if (s.indexOf("http://") === 0 || s.indexOf("https://") === 0) {
    return s;
  }
  var root = String(base || WH_BASE).replace(/\/+$/, "");
  var m = root.match(/^(https?:\/\/[^\/]+)/i);
  var origin = m ? m[1] : WH_BASE;
  if (s.charAt(0) === "/") {
    return origin + s;
  }
  return root + "/" + s;
}

function _isAdOrTrackerUrl(url) {
  if (!url) return true;
  return /(imasdk\.googleapis\.com|doubleclick|googlesyndication|juicyads|exoclick|popads|adsterra|rtmark|adcash|adtng\.com|magsrv\.com|bkcdn\.net|googletagmanager|google-analytics|facebook\.com|twitter\.com)/i.test(String(url));
}

function _isPreviewUrl(url, label) {
  var hay = (String(url || "") + " " + String(label || "")).toLowerCase();
  return /(preview|trailer|teaser|sample|_prev\.)/i.test(hay);
}

function _decodeBase64(input) {
  var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  var str = String(input || "").trim().replace(/-/g, "+").replace(/_/g, "/").replace(/[^A-Za-z0-9+/=]/g, "");
  while (str.length % 4 !== 0) str += "=";
  if (typeof atob === "function") {
    try { return atob(str); } catch (_) {}
  }
  var out = "";
  for (var i = 0; i < str.length; i += 4) {
    var e1 = chars.indexOf(str.charAt(i));
    var e2 = chars.indexOf(str.charAt(i + 1));
    var e3 = str.charAt(i + 2) === "=" ? -1 : chars.indexOf(str.charAt(i + 2));
    var e4 = str.charAt(i + 3) === "=" ? -1 : chars.indexOf(str.charAt(i + 3));
    if (e1 < 0 || e2 < 0) break;
    out += String.fromCharCode((e1 << 2) | (e2 >> 4));
    if (e3 >= 0) out += String.fromCharCode(((e2 & 15) << 4) | (e3 >> 2));
    if (e4 >= 0) out += String.fromCharCode(((e3 & 3) << 6) | e4);
  }
  return out;
}

function _whDecodeMediaUrl(encoded) {
  if (!encoded) return "";
  try {
    var x = _decodeBase64(encoded);
    if (!x) return "";
    var r = "";
    for (var i = 0; i < x.length; i++) {
      r += String.fromCharCode(x.charCodeAt(i) ^ ((13 + (i % 17)) & 255));
    }
    var rev = r.split("").reverse().join("");
    var decoded = _decodeBase64(rev);
    return _sanitizeUrl(decoded, WH_BASE);
  } catch (_) {
    return "";
  }
}

async function _fetchHtml(url, extraHeaders) {
  var headers = Object.assign({}, CONFIG.defaultHeaders, extraHeaders || {});
  var res = await komaFetch(url, { method: "GET", headers: headers });
  if (!res || !res.ok) {
    throw new Error("HTTP " + (res ? res.status : "0") + " loading " + url);
  }
  return String(res.body || "");
}

function _paginatedUrl(rawUrl, page) {
  var clean = _sanitizeUrl(rawUrl, WH_BASE);
  var p = parseInt(page || 1, 10);
  if (!Number.isFinite(p) || p <= 1) return clean;
  if (clean.indexOf("?") !== -1) {
    if (/[?&](?:page|paged)=\d+/i.test(clean)) {
      return clean.replace(/([?&](?:page|paged)=)\d+/i, "$1" + p);
    }
    return clean + "&paged=" + p;
  }
  clean = clean.replace(/\/page\/\d+\/?$/i, "");
  if (clean.charAt(clean.length - 1) !== "/") clean += "/";
  return clean + "page/" + p + "/";
}

function _parseCards(html) {
  var items = [];
  var seen = {};
  var re = /<article\b[^>]*>[\s\S]*?<\/article>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var block = m[0];
    var hrefMatch = block.match(/<a\b[^>]*href=["']([^"'#]+)["']/i);
    if (!hrefMatch) continue;
    var url = _sanitizeUrl(hrefMatch[1], WH_BASE);
    if (!url || seen[url]) continue;
    if (!/\/(?:series|videos)\//i.test(url)) continue;

    var title = "";
    var hMatch = block.match(/<h[234]\b[^>]*>([\s\S]*?)<\/h[234]>/i);
    if (hMatch) title = _stripTags(hMatch[1]);
    if (!title) {
      var tMatch = block.match(/\btitle=["']([^"']{2,160})["']/i);
      if (tMatch) title = _decodeEntities(tMatch[1]).trim();
    }
    if (!title) {
      var aMatch = block.match(/\balt=["']([^"']{2,160})["']/i);
      if (aMatch) title = _decodeEntities(aMatch[1]).trim();
    }
    if (!title) continue;

    var coverUrl = "";
    var imgAttrs = ["data-src", "data-lazy-src", "data-original", "src"];
    for (var i = 0; i < imgAttrs.length; i++) {
      var imgRe = new RegExp("\\b" + imgAttrs[i] + "\\s*=\\s*[\"']([^\"']+)[\"']", "i");
      var im = block.match(imgRe);
      if (im && im[1]) {
        var candidate = _sanitizeUrl(im[1], WH_BASE);
        if (candidate && candidate.indexOf("data:") !== 0) {
          coverUrl = candidate;
          break;
        }
      }
    }

    var badge = "";
    var bMatch = block.match(/class=["'][^"']*(?:buttoncensured|buttonyear|epx)[^"']*["'][^>]*>([\s\S]{1,80}?)<\/div>/i);
    if (bMatch) badge = _stripTags(bMatch[1]);

    seen[url] = true;
    items.push({
      id: url,
      title: title,
      coverUrl: coverUrl || null,
      sourceId: CONFIG.id,
      badge: badge || null
    });
  }
  return items;
}

function _detectHasNextPage(html, page) {
  var nextNum = parseInt(page || 1, 10) + 1;
  var lower = String(html || "").toLowerCase();
  return lower.indexOf("/page/" + nextNum + "/") !== -1
    || lower.indexOf('rel="next"') !== -1
    || lower.indexOf("next page-numbers") !== -1;
}

function _extractGenresFromHtml(html) {
  var genres = [];
  var seen = {};
  var re = /<a\b[^>]*href=["']([^"'#]*\/genre\/[^"'#]+)["'][^>]*>([\s\S]{1,60}?)<\/a>/gi;
  var m;
  while ((m = re.exec(html)) !== null) {
    var url = _sanitizeUrl(m[1], WH_BASE);
    var label = _stripTags(m[2]);
    if (!url || !label || label.length < 2 || label.length > 36) continue;
    var key = url.replace(/\/+$/, "").toLowerCase();
    if (seen[key]) continue;
    seen[key] = true;
    genres.push({ id: url, title: label, url: url, kind: "genre" });
  }
  genres.sort(function (a, b) {
    return a.title.toLowerCase().localeCompare(b.title.toLowerCase());
  });
  return genres;
}

function _extractEpisodeNumberFromUrl(url, fallback) {
  var m = String(url || "").match(/episode[-_]?(\d+)/i);
  if (m) {
    var n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return fallback;
}

async function getCategories() {
  return [
    { id: WH_BASE + "/series/", title: "All Series", url: WH_BASE + "/series/", kind: "section" },
    { id: WH_BASE + "/videos/", title: "Recent Episodes", url: WH_BASE + "/videos/", kind: "section" },
    { id: WH_BASE + "/genre/uncensored/", title: "Uncensored", url: WH_BASE + "/genre/uncensored/", kind: "genre" },
    { id: WH_BASE + "/genre/dubbed/", title: "Dubbed", url: WH_BASE + "/genre/dubbed/", kind: "genre" }
  ];
}

async function getFilters() {
  var html = await _fetchHtml(WH_BASE + "/");
  var genres = _extractGenresFromHtml(html);
  var options = genres.map(function (g) {
    return { id: g.id, title: g.title, value: g.url, url: g.url };
  });
  if (options.length === 0) return [];
  return [
    {
      id: "genres",
      title: "Genres",
      selectionMode: "single",
      options: options
    }
  ];
}

async function browse(categoryIdOrUrl, selectedFilters, page) {
  var target = "";
  if (selectedFilters && typeof selectedFilters === "object") {
    var gList = selectedFilters.genres || selectedFilters.genre;
    if (Array.isArray(gList) && gList.length > 0 && gList[0]) {
      target = String(gList[0]);
    }
  }
  if (!target) {
    target = categoryIdOrUrl ? String(categoryIdOrUrl) : (WH_BASE + "/series/");
  }
  if (target.indexOf("http") !== 0) {
    if (target.indexOf("/") === 0) {
      target = WH_BASE + target;
    } else {
      target = WH_BASE + "/genre/" + encodeURIComponent(target) + "/";
    }
  }
  var paged = _paginatedUrl(target, page || 1);
  var html = await _fetchHtml(paged);
  return {
    items: _parseCards(html),
    hasNextPage: _detectHasNextPage(html, page || 1)
  };
}

async function search(query, selectedFilters, page) {
  var q = String(query || "").trim();
  if (!q) {
    var b = await browse(WH_BASE + "/series/", selectedFilters, page || 1);
    return b.items;
  }
  var p = parseInt(page || 1, 10);
  var url = p > 1
    ? (WH_BASE + "/page/" + p + "/?s=" + encodeURIComponent(q))
    : (WH_BASE + "/?s=" + encodeURIComponent(q));
  var html = await _fetchHtml(url);
  return _parseCards(html);
}

async function getDetails(mediaId) {
  var url = _sanitizeUrl(mediaId, WH_BASE);
  var html = await _fetchHtml(url);
  var desc = "";
  var ogDesc = html.match(/<meta\b[^>]*property=["']og:description["'][^>]*content=["']([^"']+)["']/i)
    || html.match(/<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["']/i);
  if (ogDesc) desc = _decodeEntities(ogDesc[1]).trim();
  var genres = _extractGenresFromHtml(html);
  var tMatch = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  var title = tMatch ? _stripTags(tMatch[1]) : "";
  return {
    title: title || null,
    description: desc || null,
    coverUrl: null,
    genres: genres.map(function (g) { return g.title; }),
    tags: [],
    categoryLinks: genres
  };
}

async function getEpisodes(mediaId) {
  var url = _sanitizeUrl(mediaId, WH_BASE);
  if (!url) return [];
  // If already a direct /videos/ episode link, return it directly as Episode 1
  if (/\/videos\/[^\/?#]+/i.test(url) && !/\/videos\/?$/i.test(url)) {
    var epNumDirect = _extractEpisodeNumberFromUrl(url, 1);
    return [{
      id: url,
      number: epNumDirect,
      title: "Episode " + epNumDirect,
      hasSub: true,
      hasDub: /dub/i.test(url)
    }];
  }

  var html = await _fetchHtml(url);
  var epUrls = [];
  var seen = {};
  var linkRe = /<a\b[^>]*href=["'](https?:\/\/watchhentai\.net\/videos\/[^"'#?]+)["'][^>]*>/gi;
  var m;
  var seriesSlug = "";
  var sm = url.match(/\/series\/([^\/?#]+)/i);
  if (sm) {
    seriesSlug = sm[1].replace(/-id-\d+$/i, "").toLowerCase();
  }

  while ((m = linkRe.exec(html)) !== null) {
    var epUrl = _sanitizeUrl(m[1], WH_BASE);
    if (!epUrl || /\/feed\/?$/i.test(epUrl) || /\/videos\/?$/i.test(epUrl)) continue;
    if (seriesSlug && epUrl.toLowerCase().indexOf(seriesSlug) === -1) continue;
    var normKey = epUrl.replace(/\/+$/, "").toLowerCase();
    if (seen[normKey]) continue;
    seen[normKey] = true;
    epUrls.push(epUrl);
  }

  // Fallback if slug matching was too strict
  if (epUrls.length === 0 && seriesSlug) {
    linkRe.lastIndex = 0;
    while ((m = linkRe.exec(html)) !== null) {
      var epAny = _sanitizeUrl(m[1], WH_BASE);
      if (!epAny || /\/feed\/?$/i.test(epAny) || /\/videos\/?$/i.test(epAny)) continue;
      var k2 = epAny.replace(/\/+$/, "").toLowerCase();
      if (seen[k2]) continue;
      seen[k2] = true;
      epUrls.push(epAny);
    }
  }

  var episodes = epUrls.map(function (epU, idx) {
    var n = _extractEpisodeNumberFromUrl(epU, idx + 1);
    return {
      id: epU,
      number: n,
      title: "Episode " + n,
      hasSub: true,
      hasDub: /dub/i.test(epU)
    };
  });

  // Deduplicate by episode number and sort ascending
  var byNum = {};
  for (var i = 0; i < episodes.length; i++) {
    var ep = episodes[i];
    if (!byNum[ep.number]) byNum[ep.number] = ep;
  }
  return Object.keys(byNum)
    .map(function (k) { return byNum[k]; })
    .sort(function (a, b) { return a.number - b.number; });
}

function _extractEncodedSourcesFromPlayerHtml(html, refererUrl) {
  var results = [];
  var seen = {};
  var headers = {
    "Origin": WH_BASE,
    "Referer": refererUrl || (WH_BASE + "/"),
    "User-Agent": WH_UA
  };

  function pushSource(rawUrl, quality) {
    var clean = _sanitizeUrl(rawUrl, WH_BASE);
    if (!clean || _isAdOrTrackerUrl(clean) || seen[clean]) return;
    seen[clean] = true;
    results.push({
      url: clean,
      quality: quality || "auto",
      headers: headers,
      subtitles: []
    });
  }

  var arrRe = /(?:whJwSources|whVjsSources)\s*=\s*(\[[\s\S]*?\]);/gi;
  var am;
  while ((am = arrRe.exec(html)) !== null) {
    try {
      var list = JSON.parse(am[1]);
      for (var i = 0; i < list.length; i++) {
        var entry = list[i];
        if (!entry || !entry.file) continue;
        var decoded = _whDecodeMediaUrl(entry.file);
        if (decoded && /\.(?:m3u8|mp4)(?:\?|$)/i.test(decoded)) {
          pushSource(decoded, entry.label || "auto");
        }
      }
    } catch (_) {}
  }

  // Fallback to single jw.file if source arrays weren't present
  if (results.length === 0) {
    var jwMatch = html.match(/var\s+jw\s*=\s*(\{[\s\S]*?\});/i);
    if (jwMatch) {
      try {
        var jwObj = JSON.parse(jwMatch[1]);
        if (jwObj && jwObj.file) {
          var dec = _whDecodeMediaUrl(jwObj.file);
          if (dec && /\.(?:m3u8|mp4)(?:\?|$)/i.test(dec)) {
            pushSource(dec, "auto");
          }
        }
      } catch (_) {}
    }
  }

  return results;
}

function _rankStreams(streams) {
  var nonPreview = streams.filter(function (s) { return !_isPreviewUrl(s.url, s.quality); });
  var pool = nonPreview.length > 0 ? nonPreview : streams;

  function score(s) {
    var u = String(s.url || "").toLowerCase();
    var q = String(s.quality || "").toLowerCase();
    var m3u8Bonus = u.indexOf(".m3u8") !== -1 ? 200 : 0;
    var res = 50;
    if (q.indexOf("1080") !== -1 || u.indexOf("1080") !== -1) res = 100;
    else if (q.indexOf("720") !== -1 || u.indexOf("720") !== -1) res = 70;
    else if (q.indexOf("480") !== -1 || u.indexOf("480") !== -1) res = 40;
    else if (q.indexOf("360") !== -1 || u.indexOf("360") !== -1) res = 20;
    return m3u8Bonus + res;
  }

  return pool.slice().sort(function (a, b) { return score(b) - score(a); });
}

async function getStream(episodeId, audioMode) {
  var epUrl = _sanitizeUrl(episodeId, WH_BASE);
  if (!epUrl) {
    throw new Error("Invalid episode URL.");
  }

  // Never try to extract streams from a /series/ landing page — resolve its first /videos/ episode
  if (/\/series\//i.test(epUrl)) {
    var eps = await getEpisodes(epUrl);
    if (!eps.length) {
      throw new Error("No episodes found on series page: " + epUrl);
    }
    epUrl = eps[0].id;
  }

  var epHtml = await _fetchHtml(epUrl, { "Referer": WH_BASE + "/" });
  var playerUrls = [];
  var seenPlayers = {};

  function addPlayer(u) {
    var clean = _sanitizeUrl(u, epUrl);
    if (!clean || _isAdOrTrackerUrl(clean) || seenPlayers[clean]) return;
    seenPlayers[clean] = true;
    playerUrls.push(clean);
  }

  // 1. Direct /player/ and /player-alt/ embed URLs
  var plRe = /https?:\/\/watchhentai\.net\/player(?:-alt)?\/[^"'\s<>\\]+/gi;
  var pm;
  while ((pm = plRe.exec(epHtml)) !== null) {
    addPlayer(pm[0]);
  }

  // 2. Direct iframe embeds
  var iframeRe = /<iframe\b[^>]*\bsrc=["']([^"']+)["']/gi;
  var im;
  while ((im = iframeRe.exec(epHtml)) !== null) {
    addPlayer(im[1]);
  }

  // 3. DooPlay player option AJAX fallback
  var optRe = /dooplay_player_option[^>]*data-type=["']([^"']+)["'][^>]*data-post=["'](\d+)["'][^>]*data-nume=["']([^"']+)["']/gi;
  var om;
  while ((om = optRe.exec(epHtml)) !== null) {
    try {
      var body = "action=doo_player_ajax&post=" + encodeURIComponent(om[2]) + "&nume=" + encodeURIComponent(om[3]) + "&type=" + encodeURIComponent(om[1]);
      var ajaxRes = await komaFetch(WH_BASE + "/wp-admin/admin-ajax.php", {
        method: "POST",
        headers: {
          "User-Agent": WH_UA,
          "Referer": epUrl,
          "Origin": WH_BASE,
          "Content-Type": "application/x-www-form-urlencoded"
        },
        body: body
      });
      if (ajaxRes && ajaxRes.ok && ajaxRes.body) {
        var json = JSON.parse(ajaxRes.body);
        if (json && json.embed_url) addPlayer(json.embed_url);
      }
    } catch (_) {}
  }

  // 4. Fetch every player page and decode whJwSources / whVjsSources FIRST (avoids stale 404 ld+json URLs)
  var collected = [];
  var seenStreams = {};
  function appendUnique(list) {
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (!s || !s.url || seenStreams[s.url]) continue;
      seenStreams[s.url] = true;
      collected.push(s);
    }
  }

  for (var p = 0; p < playerUrls.length; p++) {
    try {
      var pHtml = await _fetchHtml(playerUrls[p], { "Referer": epUrl, "Origin": WH_BASE });
      appendUnique(_extractEncodedSourcesFromPlayerHtml(pHtml, epUrl));
    } catch (_) {}
  }

  // 5. Fallback to direct mp4/m3u8 URLs in episode HTML only if encoded player sources were empty
  if (collected.length === 0) {
    var fallbackHeaders = { "Origin": WH_BASE, "Referer": epUrl, "User-Agent": WH_UA };
    var directRe = /https?:\/\/[^"'\s<>\\]+?\.(?:m3u8|mp4)(?:\?[^"'\s<>\\]*)?/gi;
    var dm;
    while ((dm = directRe.exec(epHtml)) !== null) {
      var clean = _sanitizeUrl(dm[0], epUrl);
      if (clean && !_isAdOrTrackerUrl(clean) && !seenStreams[clean]) {
        seenStreams[clean] = true;
        collected.push({ url: clean, quality: "auto", headers: fallbackHeaders, subtitles: [] });
      }
    }
  }

  var ranked = _rankStreams(collected);
  if (ranked.length === 0) {
    throw new Error("No playable .m3u8 or .mp4 stream found for " + epUrl);
  }
  return ranked;
}

var KomaSource = {
  id: CONFIG.id,
  name: CONFIG.name,
  mediaType: CONFIG.mediaType,
  version: CONFIG.version,
  lang: CONFIG.lang,
  isNsfw: CONFIG.isNsfw,
  audioModes: CONFIG.audioModes,
  baseUrl: CONFIG.baseUrl,
  search: search,
  getEpisodes: getEpisodes,
  getStream: getStream,
  getCategories: getCategories,
  getFilters: getFilters,
  browse: browse,
  getDetails: getDetails
};
