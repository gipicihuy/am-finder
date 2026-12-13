import { spawn } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, mkdirSync, statSync, renameSync, promises as fsp } from 'node:fs'
import path from 'node:path'
import { quotaBlockedMinutes, noteDailyQuota } from './tikwm-quota.js'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const BROWSER_HEADERS = [
  'Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'Accept-Language: en-US,en;q=0.9'
]
const API_HEADERS = [
  'Accept: application/json, text/plain, */*',
  'Accept-Language: en-US,en;q=0.9',
  'Referer: https://www.tiktok.com/search?q=preset',
  'sec-fetch-dest: empty',
  'sec-fetch-mode: cors',
  'sec-fetch-site: same-origin'
]

let logSink = (line) => {
  try { process.stderr.write(line + '\n') } catch {}
}

function setLog (fn) {
  logSink = typeof fn === 'function' ? fn : () => {}
}

function log (...args) {
  try { logSink(args.join(' ')) } catch {}
}

function decodeEntities (s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
}

function stripTags (s) {
  return decodeEntities(s.replace(/<[^>]*>/g, ' '))
    .replace(/<[^<>]*$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function shuffle (arr) {
  const r = arr.slice()
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[r[i], r[j]] = [r[j], r[i]]
  }
  return r
}

async function curlText (url, opts = {}) {
  const timeout = opts.timeout || 20000
  const bin = process.env.CURL_PATH || 'curl'
  const args = [
    '-s', '-L', '--compressed',
    '-m', String(Math.max(3, Math.ceil(timeout / 1000))),
    '-A', UA
  ]
  for (const h of opts.headers || []) args.push('-H', h)
  if (opts.jar) args.push('-b', opts.jar, '-c', opts.jar)
  if (opts.hdrFile) args.push('-D', opts.hdrFile)
  args.push('--write-out', '\n%{http_code}', url)
  const out = await new Promise((resolve, reject) => {
    let buf = ''
    let err = ''
    const p = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const timer = setTimeout(() => {
      p.kill('SIGKILL')
      reject(new Error('timeout request'))
    }, timeout + 5000)
    p.on('error', (e) => {
      clearTimeout(timer)
      reject(e.code === 'ENOENT' ? Object.assign(new Error('NO_CURL'), { noCurl: true }) : e)
    })
    p.stdout.on('data', (d) => (buf += d))
    p.stderr.on('data', (d) => (err += d))
    p.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0 && !buf) return reject(new Error(err.trim().split('\n').pop() || `curl exit ${code}`))
      resolve(buf)
    })
  }).catch(async (e) => {
    if (!e.noCurl) throw e
    log('[search] curl tidak ada, pakai fetch bawaan node (bisa kena blokir)')
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, ...(opts.headers || []).reduce((o, h) => {
        const i = h.indexOf(':')
        if (i > 0) o[h.slice(0, i).trim()] = h.slice(i + 1).trim()
        return o
      }, {}) },
      signal: AbortSignal.timeout(timeout)
    })
    return `${await r.text()}\n${r.status}`
  })
  const cut = out.lastIndexOf('\n')
  const status = Number(out.slice(cut + 1)) || 0
  const body = cut >= 0 ? out.slice(0, cut) : out
  return { status, body }
}

function fetchHtml (url, timeout) {
  return curlText(url, { timeout, headers: BROWSER_HEADERS })
}

function extractTiktokUrls (html) {
  const re = /https?:\/\/(?:www\.)?tiktok\.com\/@[A-Za-z0-9._]+\/(?:video|photo)\/\d+|https?:\/\/vt\.tiktok\.com\/[A-Za-z0-9]+/g
  return [...new Set(html.match(re) || [])]
}

function normalizeUrl (u) {
  return u.replace(/^http:/, 'https:').replace('//m.tiktok.com', '//www.tiktok.com')
}

function itemFromUrl (url, snippet) {
  const handle = (url.match(/tiktok\.com\/(@[A-Za-z0-9._]+)/) || [])[1] || ''
  const kind = (url.match(/\/(video|photo)\//) || [])[1] || (url.includes('vt.tiktok.com') ? 'short' : '')
  return { url: normalizeUrl(url), handle, kind, snippet: String(snippet || '').slice(0, 180) }
}

function parseBrave (html, limit) {
  const parts = html.split(/class="snippet[ "]/).slice(1)
  const out = []
  const seen = new Set()
  for (const p of parts) {
    if (out.length >= limit) break
    const m = p.match(/href="(https?:\/\/(?:www\.)?tiktok\.com\/@[A-Za-z0-9._]+\/(?:video|photo)\/\d+)"/) ||
      p.match(/href="(https?:\/\/vt\.tiktok\.com\/[A-Za-z0-9]+)"/)
    if (!m) continue
    const url = normalizeUrl(m[1])
    if (seen.has(url)) continue
    seen.add(url)
    const body = p.slice(p.indexOf('>') + 1)
    const txt = stripTags(body.slice(0, 4000))
      .replace(/^TikTok\s+/i, '')
      .replace(/^(?:www\.)?tiktok\.com\s*›\s*/i, '')
      .replace(/^@\S+\s*›\s*video\s*›\s*\d+\s*/i, '')
      .replace(/^tiktok\s*›\s*/i, '')
    const it = itemFromUrl(url, txt)
    const img = p.match(/<img[^>]+(?:data-src|src)="(https?:[^"]+)"/)
    if (img) it.thumb = img[1].replace(/&amp;/g, '&')
    out.push(it)
  }
  return out
}

function parseSearx (html, limit) {
  const out = []
  const seen = new Set()
  const push = (url, snippet) => {
    const it = itemFromUrl(url, snippet)
    if (seen.has(it.url)) return
    seen.add(it.url)
    out.push(it)
  }
  const parts = html.split(/class="result[\s"]/).slice(1)
  for (const p of parts) {
    if (out.length >= limit) break
    const m = p.match(/href="(https?:\/\/(?:www\.)?tiktok\.com\/@[A-Za-z0-9._]+\/(?:video|photo)\/\d+)"/) ||
      p.match(/href="(https?:\/\/vt\.tiktok\.com\/[A-Za-z0-9]+)"/)
    if (!m) continue
    const content = p.match(/<p class="content">([\s\S]*?)<\/p>/)
    push(m[1], content ? stripTags(content[1]) : '')
    const img = p.match(/<img[^>]+(?:data-src|src)="(https?:[^"]+)"/)
    if (img && out.length) out[out.length - 1].thumb = img[1].replace(/&amp;/g, '&')
  }
  if (!out.length) {
    for (const u of extractTiktokUrls(html)) {
      if (out.length >= limit) break
      push(u, '')
    }
  }
  return out.slice(0, limit)
}

// Foto profil kreator: hanya URL http(s) (path relatif tikwm dilengkapi hostnya).
function avatarUrl (value) {
  if (Array.isArray(value)) value = value[0]
  const v = typeof value === 'string' ? value.trim() : ''
  if (!v) return ''
  if (v.startsWith('//')) return 'https:' + v
  if (v.startsWith('/')) return 'https://www.tikwm.com' + v
  return /^https?:\/\//i.test(v) ? v : ''
}

function parseTikTokJson (body, limit) {
  let j
  try { j = JSON.parse(body) } catch { return [] }
  const out = []
  const seen = new Set()
  const walk = (n) => {
    if (out.length >= limit * 2) return
    if (Array.isArray(n)) { for (const x of n) walk(x); return }
    if (!n || typeof n !== 'object') return
    const id = n.id ?? n.aweme_id
    const handle = n.author?.unique_id || n.authorInfo?.unique_id || n.author?.uniqueId
    if (id && handle && /^\d{14,20}$/.test(String(id))) {
      const kind = (n.media_type === 2 || n.image_post_info || n.item_type === 'image') ? 'photo' : 'video'
      const url = `https://www.tiktok.com/@${handle}/${kind}/${id}`
      if (!seen.has(url)) {
        seen.add(url)
        const avatar = avatarUrl(n.author?.avatar_thumb?.url_list?.[0] || n.author?.avatar_thumb || n.author?.avatarThumb || n.author?.avatar_medium?.url_list?.[0] || n.author?.avatar || n.authorInfo?.avatarThumb)
        out.push({ url, handle: '@' + handle, kind, snippet: String(n.desc || n.title || '').slice(0, 180), ...(avatar ? { avatar } : {}) })
      }
    }
    for (const v of Object.values(n)) if (v && typeof v === 'object') walk(v)
  }
  walk(j)
  return out.slice(0, limit)
}

// Di data/, bukan /tmp. /tmp ikut terhapus waktu reboot, dan hasil pencarian
// tersimpan justru jadi penyelamat terakhir waktu kuota harian tikwm habis.
const DATA_DIR = path.join(process.cwd(), 'data')
const CACHE_FILE = path.join(DATA_DIR, 'ttsearch.cache.json')
const META_FILE = path.join(DATA_DIR, 'ttsearch.meta.json')
const CACHE_TTL = 6 * 60 * 60 * 1000
const STALE_TTL = 7 * 24 * 60 * 60 * 1000
const META_KEY = '__meta__'
const INST_URL = 'https://searx.space/data/instances.json'
const BRAVE_COOLDOWN = 10 * 60 * 1000
// Batas jumlah query yang disimpan. Tanpa ini cache tumbuh tanpa batas
// (pernah sampai 218 MB / 4000+ query) dan tiap pencarian jadi lambat
// karena seluruh file di-parse ulang.
const CACHE_MAX_ENTRIES = 300

// Cache di memori, divalidasi lewat mtime file. Tujuan: file cuma di-parse
// sekali per proses, bukan tiap kali cachedResult()/saveCacheEntry() dipanggil.
let cacheMem = null
let cacheMtime = -1
let writeTimer = null

function loadCache () {
  try {
    if (!existsSync(CACHE_FILE)) return {}
    const mtime = statSync(CACHE_FILE).mtimeMs
    if (cacheMem && mtime === cacheMtime) return cacheMem
    const c = JSON.parse(readFileSync(CACHE_FILE, 'utf8'))
    cacheMem = c && typeof c === 'object' ? c : {}
    cacheMtime = mtime
    return cacheMem
  } catch { return {} }
}

function flushCacheDisk () {
  if (!cacheMem) return
  try {
    mkdirSync(DATA_DIR, { recursive: true })
    const tmp = `${CACHE_FILE}.tmp`
    fsp.writeFile(tmp, JSON.stringify(cacheMem)).then(() => {
      try {
        renameSync(tmp, CACHE_FILE)
        cacheMtime = statSync(CACHE_FILE).mtimeMs
      } catch {}
    }).catch(() => {})
  } catch {}
}

function writeCache (c) {
  cacheMem = c
  if (writeTimer) return
  writeTimer = setTimeout(() => {
    writeTimer = null
    flushCacheDisk()
  }, 3000)
}

/** Buang entri paling lama kalau melewati batas. */
function pruneCache (c) {
  const keys = Object.keys(c).filter((k) => k !== META_KEY)
  if (keys.length <= CACHE_MAX_ENTRIES) return
  keys.sort((a, b) => (c[b]?.t || 0) - (c[a]?.t || 0))
  for (const k of keys.slice(CACHE_MAX_ENTRIES)) delete c[k]
}

function getMeta () {
  try {
    const s = JSON.parse(readFileSync(META_FILE, 'utf8'))
    if (s && typeof s === 'object') return s
  } catch { /* belum ada file meta terpisah */ }
  const m = loadCache()[META_KEY]
  return m && typeof m === 'object' ? m : {}
}

function setMeta (patch) {
  try {
    mkdirSync(DATA_DIR, { recursive: true })
    writeFileSync(META_FILE, JSON.stringify({ ...getMeta(), ...patch }))
  } catch {}
}

function saveCacheEntry (query, items) {
  const c = loadCache()
  c[query.trim().toLowerCase()] = { t: Date.now(), items }
  pruneCache(c)
  writeCache(c)
}

function isThumbExpired (thumb) {
  if (!thumb || typeof thumb !== 'string') return false
  if (thumb.startsWith('/')) return false
  const m = thumb.match(/[?&](?:x-expires|expire)=(\d+)/i)
  if (m) {
    const sec = Number(m[1])
    if (!Number.isNaN(sec) && sec > 0) {
      return sec * 1000 <= Date.now() + 60_000
    }
  }
  const pm = thumb.match(/\/([a-f0-9]{32})\/([a-f0-9]{8})\//i)
  if (pm) {
    const expiresSec = parseInt(pm[2], 16)
    if (!Number.isNaN(expiresSec) && expiresSec > 1_000_000_000) {
      return expiresSec * 1000 <= Date.now() + 60_000
    }
  }
  return false
}

function normalizePlayUrl (value) {
  if (Array.isArray(value)) value = value[0]
  const v = typeof value === 'string' ? value.trim() : ''
  if (!v) return ''
  let full = ''
  if (v.startsWith('//')) full = 'https:' + v
  else if (v.startsWith('/')) full = 'https://www.tikwm.com' + v
  else if (/^https:\/\//i.test(v)) full = v
  if (!full) return ''
  if (isThumbExpired(full)) return ''
  return full
}

function cachedResult (query, opts, maxAge, requireValidThumb = false) {
  const hit = loadCache()[query.trim().toLowerCase()]
  if (!hit?.items?.length) return null
  const age = Date.now() - hit.t
  if (age > maxAge) return null

  // Salin item agar resolusi thumbnail tidak merusak cache mentah
  const items = hit.items.slice(0, opts.limit).map((it) => {
    const itm = { ...it }
    if (itm.playUrl && isThumbExpired(itm.playUrl)) {
      delete itm.playUrl
    }
    return itm
  })

  // Kalau cache lama sama sekali tidak memiliki avatar pada item-nya,
  // abaikan cache segar agar pencarian baru membawa avatar profil kreator.
  if (maxAge <= CACHE_TTL) {
    const fromYoutube = items.some((it) => /youtube\.com|youtu\.be/.test((it && it.url) || ''))
    const hasAnyAvatar = items.some((it) => it && it.avatar)
    if (!fromYoutube && !hasAnyAvatar && items.length > 0) return null
  }

  if (requireValidThumb) {
    const sample = items.find((it) => it && it.thumb)
    if (sample && isThumbExpired(sample.thumb)) {
      let hasValid = false
      for (const it of items) {
        if (it.thumbFallback && !isThumbExpired(it.thumbFallback)) {
          it.thumb = it.thumbFallback
          hasValid = true
        }
      }
      if (!hasValid) return null
    }
  }

  return {
    items,
    ageMin: Math.round(age / 60000)
  }
}

// Kata yang terlalu umum untuk dijadikan dasar pencocokan cache.
const STOPWORDS = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'dengan', 'ini', 'itu', 'ada',
  'aja', 'saja', 'nya', 'the', 'and', 'for', 'with', 'this', 'that'
])

function queryTokens (s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w))
}

// Fallback terakhir: query mirip (misal user nambah lirik) tetap dapat hasil
// dari cache ketimbang error, selama ada cukup kata yang sama.
function fuzzyCachedResult (query, opts, maxAge) {
  const qTokens = new Set(queryTokens(query))
  if (qTokens.size < 2) return null
  const c = loadCache()
  let best = null
  for (const key of Object.keys(c)) {
    if (key === META_KEY) continue
    const hit = c[key]
    if (!hit?.items?.length) continue
    if (Date.now() - (hit.t || 0) > maxAge) continue
    const kTokens = [...new Set(queryTokens(key))]
    if (kTokens.length < 2) continue
    const matched = kTokens.filter((t) => qTokens.has(t)).length
    if (matched < 2) continue
    const score = 0.6 * (matched / kTokens.length) + 0.4 * (matched / qTokens.size)
    if (!best || score > best.score) best = { score, key, hit }
  }
  if (!best || best.score < 0.6) return null
  const items = best.hit.items.slice(0, opts.limit).map((it) => {
    const itm = { ...it }
    if (itm.playUrl && isThumbExpired(itm.playUrl)) delete itm.playUrl
    if (isThumbExpired(itm.thumb) && itm.thumbFallback && !isThumbExpired(itm.thumbFallback)) {
      itm.thumb = itm.thumbFallback
    }
    return itm
  })
  return {
    items,
    key: best.key,
    score: best.score,
    ageMin: Math.round((Date.now() - best.hit.t) / 60000)
  }
}

const TIKWM = 'https://www.tikwm.com'
const TIKWM_HEADERS = {
  'user-agent': UA,
  accept: 'application/json, text/plain, */*',
  'accept-language': 'en-US,en;q=0.9',
  referer: 'https://www.tikwm.com/',
  origin: 'https://www.tikwm.com'
}

// Free API tikwm nge-limit 1 request/detik DAN 10.000 request/hari.
// Jadi tiap halaman harus jeda minimal ~1.2s atau dibalas `code -1`, dan
// jumlah halaman harus dijaga — 1 halaman = 30 video = 1 request kuota.
const TIKWM_PAGE = 30
const TIKWM_MAX = 30
const TIKWM_MAX_PAGES = 3
const TIKWM_DELAY = 1200
// Status kuota harian ada di lib/tikwm-quota.js — satu file bersama yang juga
// dibaca scraper. Begitu scraper (proses terpisah per request) melihat kuota
// habis, pencarian ikut berhenti tanpa perlu menunggu gagal sendiri dulu.
const tikwmQuotaBlocked = quotaBlockedMinutes

async function searchTikwm (query, opts) {
  const sisa = tikwmQuotaBlocked()
  if (sisa) throw Object.assign(new Error(`kuota tikwm harian habis (cooldown ${sisa}m)`), { quota: true })
  const out = []
  const seen = new Set()
  let cursor = 0
  let lastErr = ''
  const max = Math.min(opts.limit, TIKWM_MAX)
  while (out.length < max && cursor < TIKWM_PAGE * TIKWM_MAX_PAGES) {
    const u = TIKWM + '/api/feed/search/?' + new URLSearchParams({
      keywords: query, count: '30', cursor: String(cursor), HD: '1'
    })
    let d = null
    for (let i = 0; i < 3 && !d; i++) {
      try {
        const r = await fetch(u, { headers: TIKWM_HEADERS, signal: AbortSignal.timeout(Math.min(opts.timeout, 20000)) })
        const txt = await r.text()
        if (r.status === 200 && txt.trim().startsWith('{')) {
          const j = JSON.parse(txt)
          if (j.code === 0) d = j.data
          else lastErr = j.msg || 'code ' + j.code
        } else lastErr = 'HTTP ' + r.status
      } catch (e) { lastErr = e.message }
      if (!d) {
        // "Free Api Limit" = kena throttle 1 req/s, tunggu lebih lama
        const wait = lastErr.includes('Free Api Limit') ? 1500 * (i + 1) : 700 * (i + 1)
        await new Promise((r) => setTimeout(r, wait))
      }
    }
    if (!d) {
      // Kuota harian habis: berhenti di sini dan tahan percobaan tikwm
      // supaya sisa jatah tidak terbakar sia-sia.
      if (noteDailyQuota(lastErr)) {
        log(`[tikwm] kuota harian habis — jeda ${quotaBlockedMinutes()} menit`)
      }
      break
    }
    const vids = d.videos || []
    if (!vids.length) break
    const before = out.length
    for (const v of vids) {
      const id = v.video_id || v.id
      if (!id || seen.has(id)) continue
      seen.add(id)
      const isPhoto = (v.images || []).length > 0
      const handle = v.author?.unique_id || ''
      if (!handle) continue
      const mainCover = v.cover || v.origin_cover || (v.images || [])[0] || ''
      const fallbackCover = v.origin_cover || v.ai_dynamic_cover || ''
      const playUrl = !isPhoto ? normalizePlayUrl(v.play || v.wmplay || v.hdplay) : ''
      out.push({
        url: 'https://www.tiktok.com/@' + handle + '/' + (isPhoto ? 'photo' : 'video') + '/' + id,
        handle: '@' + handle,
        kind: isPhoto ? 'photo' : 'video',
        snippet: String(v.title || '').split('\n')[0].slice(0, 180),
        thumb: mainCover,
        thumbFallback: fallbackCover && fallbackCover !== mainCover ? fallbackCover : undefined,
        avatar: avatarUrl(v.author?.avatar || v.author?.avatar_thumb?.url_list?.[0] || v.author?.avatar_thumb || v.author?.avatarThumb || v.author?.avatar_medium) || undefined,
        ...(playUrl ? { playUrl } : {}),
        duration: Number(v.duration) || 0,
        stats: { playCount: v.play_count || 0, likeCount: v.digg_count || 0 }
      })
      if (out.length >= max) break
    }
    // halaman habis isinya duplikat semua -> feed mentok, jangan buang request
    if (out.length === before) break
    cursor += TIKWM_PAGE
    if (out.length < max) await new Promise((r) => setTimeout(r, TIKWM_DELAY))
  }
  if (!out.length) throw new Error(lastErr || 'tikwm tidak punya hasil untuk keyword ini')
  log(`[tikwm] ${out.length} video ketemu`)
  return { pageUrl: TIKWM + '/api/feed/search/?keywords=' + encodeURIComponent(query), items: out.slice(0, max) }
}

async function searchBrave (query, opts) {
  const tries = [
    `site:tiktok.com ${query}`,
    `${query} tiktok alight motion`
  ]
  let lastErr = ''
  for (const q of tries) {
    const url = `https://search.brave.com/search?q=${encodeURIComponent(q)}`
    log(`[brave] "${q}"`)
    let r
    try {
      r = await fetchHtml(url, opts.timeout)
    } catch (e) {
      lastErr = e.message
      log(`[brave] request gagal: ${e.message}`)
      continue
    }
    if (r.status === 429 || r.status === 503) {
      setMeta({ braveUntil: Date.now() + BRAVE_COOLDOWN })
      throw Object.assign(new Error(`rate limit Brave (${r.status})`), { limited: true })
    }
    const blocked = r.status !== 200 ||
      /unusual traffic|are you a robot|captcha/i.test(r.body.slice(0, 20000))
    if (blocked) {
      lastErr = `status ${r.status} (diblokir)`
      log(`[brave] diblokir (${lastErr})`)
      continue
    }
    const items = parseBrave(r.body, opts.limit)
    log(`[brave] ${items.length} video ketemu`)
    if (items.length) return { pageUrl: url, items }
    lastErr = 'tidak ada hasil tiktok di halaman hasil'
  }
  throw new Error(lastErr || 'brave gagal')
}

async function searxPool (opts) {
  const meta = getMeta()
  let list = Array.isArray(meta.instances) ? meta.instances : []
  const age = Date.now() - (meta.instancesAt || 0)
  if (!list.length || age > 24 * 60 * 60 * 1000) {
    try {
      const resp = await fetch(INST_URL, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(Math.min(opts.timeout, 15000))
      })
      const j = await resp.json()
      const fresh = Object.entries(j.instances || {})
        .filter(([, v]) => v.network_type === 'normal' && (!v.http?.status_code || v.http.status_code < 400))
        .map(([u]) => String(u).replace(/\/$/, ''))
        .filter((u) => /^https:\/\//.test(u))
      if (fresh.length) {
        list = fresh
        setMeta({ instances: fresh, instancesAt: Date.now() })
        log(`[searx] daftar instance: ${fresh.length}`)
      }
    } catch (e) {
      log(`[searx] gagal ambil daftar instance: ${e.message}`)
    }
  }
  const good = (getMeta().goodInstances || []).filter((h) => typeof h === 'string' && !isBadInstance(h))
  const rest = list.filter((h) => !good.includes(h) && !isBadInstance(h))
  return [...shuffle(good), ...shuffle(rest)]
}

async function searchSearx (query, opts) {
  const pool = await searxPool(opts)
  if (!pool.length) throw new Error('daftar instance kosong')
  const tries = [`site:tiktok.com inurl:video ${query}`, `site:tiktok.com ${query}`]
  const attemptLimit = Math.min(8, pool.length)
  const already = new Set()
  let attempts = 0
  let lastErr = ''

  for (const q of tries) {
    const hosts = pool.filter((h) => !already.has(h)).slice(0, attemptLimit - attempts)
    if (!hosts.length) break
    for (const h of hosts) already.add(h)
    attempts += hosts.length

    // Kejar beberapa instance sekaligus: yang pertama berhasil menang,
    // sisanya dibiarkan (hasilnya nggak dipakai tapi tetap dicatat sehat/rusak).
    const settled = await Promise.allSettled(hosts.map(async (host) => {
      const url = `${host}/search?q=${encodeURIComponent(q)}`
      const r = await curlText(url, {
        timeout: Math.min(opts.timeout, 5000),
        headers: BROWSER_HEADERS
      })
      if (r.status !== 200) {
        markBadInstance(host, 30 * 60 * 1000)
        throw new Error(`${host} ${r.status || 'mati'}`)
      }
      if (/verifying your browser|anubis|just a moment|security check|attention required/i.test(r.body.slice(0, 4000))) {
        markBadInstance(host, 60 * 60 * 1000)
        throw new Error(`${host} challenge`)
      }
      const items = parseSearx(r.body, opts.limit)
      if (!items.length) {
        markBadInstance(host, 10 * 60 * 1000)
        throw new Error(`${host} tanpa hasil`)
      }
      return { host, url, items }
    }))

    const ok = settled.find((s) => s.status === 'fulfilled')
    if (ok) {
      log(`[searx] ${ok.value.host} -> ${ok.value.items.length} video`)
      rememberGoodInstance(ok.value.host)
      return { pageUrl: ok.value.url, items: ok.value.items }
    }
    lastErr = settled
      .map((s) => (s.status === 'rejected' ? s.reason.message : ''))
      .filter(Boolean)
      .join(' | ') || lastErr
  }
  throw new Error(lastErr || 'searx gagal')
}

function parseYoutube (html, limit) {
  const m = html.match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/)
  if (!m) return []
  let j
  try { j = JSON.parse(m[1]) } catch { return [] }
  const out = []
  const seen = new Set()
  const walk = (n) => {
    if (out.length >= limit || !n || typeof n !== 'object') return
    if (Array.isArray(n)) {
      for (const x of n) walk(x)
      return
    }
    const v = n.videoRenderer
    if (v?.videoId) {
      if (!seen.has(v.videoId)) {
        seen.add(v.videoId)
        const title = (v.title?.runs || []).map((x) => x.text).join('')
        const thumb = v.thumbnail?.thumbnails?.slice(-1)[0]?.url || ''
        out.push({
          url: `https://www.youtube.com/watch?v=${v.videoId}`,
          handle: v.ownerText?.runs?.[0]?.text || '',
          kind: 'video',
          snippet: String(title).slice(0, 180),
          thumb
        })
      }
      return
    }
    for (const x of Object.values(n)) walk(x)
  }
  walk(j)
  return out
}

async function searchYoutube (query, opts) {
  const variants = [query, `${query} xml`]
  const out = []
  const seen = new Set()
  let lastErr = ''
  let pageUrl = ''
  for (const q of variants) {
    if (out.length >= 10) break
    const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`
    log(`[youtube] "${q}"`)
    try {
      const r = await fetchHtml(url, opts.timeout)
      if (r.status === 429) {
        setMeta({ youtubeUntil: Date.now() + 10 * 60 * 1000 })
        throw Object.assign(new Error('rate limit YouTube (429)'), { limited: true })
      }
      if (r.status !== 200) throw new Error(`YouTube status ${r.status}`)
      pageUrl = pageUrl || url
      for (const it of parseYoutube(r.body, opts.limit)) {
        if (seen.has(it.url)) continue
        seen.add(it.url)
        out.push(it)
        if (out.length >= opts.limit) break
      }
    } catch (e) {
      lastErr = e.message
      if (e.limited) throw e
    }
    if (out.length) await new Promise((r) => setTimeout(r, 300))
  }
  log(`[youtube] ${out.length} video ketemu`)
  if (!out.length) throw new Error(lastErr || 'tidak ada hasil YouTube')
  return { pageUrl: pageUrl || 'https://www.youtube.com', items: out.slice(0, opts.limit) }
}

function markBadInstance (host, ms) {
  const bad = { ...(getMeta().badInstances || {}) }
  bad[host] = Date.now() + ms
  setMeta({ badInstances: bad })
}

function isBadInstance (host) {
  const bad = getMeta().badInstances || {}
  return (bad[host] || 0) > Date.now()
}

function rememberGoodInstance (host) {
  const good = (getMeta().goodInstances || []).filter((h) => h !== host)
  good.unshift(host)
  setMeta({ goodInstances: good.slice(0, 20) })
}

let SIGNER = 'unknown'
function engineOrder (opts) {
  if (opts.engine && opts.engine !== 'auto') return [opts.engine]
  return ['tikwm', 'brave', 'youtube', 'searx']
}

// "Free Api Limit: 10000 request/ 1 day." = kuota harian habis, beda sama
// "Free Api Limit: 1 request/second." yang cuma nge-throttle sebentar.
function isDailyQuotaError (msg) {
  return /request\s*\/\s*\d+\s*day/i.test(msg || '')
}

async function searchTiktok (query, opts) {
  if (process.env.TT_HTML_FILE) {
    const html = readFileSync(process.env.TT_HTML_FILE, 'utf8')
    const items = (html.includes('class="snippet') ? parseBrave(html, opts.limit) : parseSearx(html, opts.limit))
    log(`[debug] parse ${process.env.TT_HTML_FILE} -> ${items.length} video`)
    return { pageUrl: `file://${process.env.TT_HTML_FILE}`, items, engine: 'file' }
  }
  const fresh = opts.refresh ? null : cachedResult(query, opts, CACHE_TTL, true)
  if (fresh) {
    log(`[cache] pakai hasil simpanan (${fresh.ageMin} menit lalu)`)
    return { pageUrl: 'cache', items: fresh.items, fromCache: true, engine: 'cache' }
  }

  const order = engineOrder(opts)
  const tried = []
  const errs = []
  for (const name of order) {
    const meta = getMeta()
    if (name === 'tikwm' && opts.engine === 'auto') {
      const sisa = tikwmQuotaBlocked()
      if (sisa) {
        log(`[tikwm] kuota harian habis, sisa cooldown ${sisa} menit, lompat ke engine berikutnya`)
        tried.push({ engine: 'tikwm', ok: false, note: `kuota habis ${sisa}m` })
        continue
      }
    }
    if (name === 'brave' && opts.engine === 'auto' && meta.braveUntil && Date.now() < meta.braveUntil) {
      const sisa = Math.ceil((meta.braveUntil - Date.now()) / 60000)
      log(`[brave] masih cooldown ${sisa} menit, lompat ke engine berikutnya`)
      tried.push({ engine: 'brave', ok: false, note: `cooldown ${sisa}m` })
      continue
    }
    if (name === 'youtube' && opts.engine === 'auto' && meta.youtubeUntil && Date.now() < meta.youtubeUntil) {
      const sisa = Math.ceil((meta.youtubeUntil - Date.now()) / 60000)
      log(`[youtube] masih cooldown ${sisa} menit, lompat ke engine berikutnya`)
      tried.push({ engine: 'youtube', ok: false, note: `cooldown ${sisa}m` })
      continue
    }
    try {
      const fn = name === 'tikwm' ? searchTikwm
        : name === 'brave' ? searchBrave
          : name === 'youtube' ? searchYoutube
            : searchSearx
        const res = await fn(query, opts)
        res.tried = tried.concat({ engine: name, ok: true, note: `${res.items.length} hasil` })
        res.engine = name
        // Wajib disimpan. Tanpa baris ini hasil pencarian tidak pernah masuk
        // cache — padahal cachedResult() selalu membacanya — sehingga setiap
        // pencarian (tiap-tiap request) memanggil tikwm lagi dan jadi penyumbang
        // terbesar habisnya kuota harian 10.000. Query yang sama ulang jadi gratis.
        if (res.items.length) saveCacheEntry(query, res.items)
        return res
    } catch (e) {
      log(`[${name}] gagal: ${e.message}`)
      tried.push({ engine: name, ok: false, note: e.message })
      errs.push(`${name}: ${e.message}`)
      // Kuota harian habis: engine lain gak bakal nyelamatin (brave diblokir,
      // searx gak punya indeks TikTok yang berguna), dan nyoba terus cuma
      // bikin semua instance searx ke-blacklist 30 menit. Berhenti di sini.
      if (isDailyQuotaError(e.message)) {
        log(`[${name}] kuota harian habis — stop, tidak coba engine lain`)
        break
      }
    }
  }

  const old = cachedResult(query, opts, STALE_TTL, false)
  if (old) {
    for (const it of old.items) {
      if (isThumbExpired(it.thumb) && it.thumbFallback && !isThumbExpired(it.thumbFallback)) {
        it.thumb = it.thumbFallback
      }
    }
    log(`[cache] semua engine gagal -> pakai hasil simpanan (${old.ageMin} menit lalu)`)
    return { pageUrl: 'cache', items: old.items, fromCache: true, engine: 'cache', tried }
  }
  const similar = fuzzyCachedResult(query, opts, STALE_TTL)
  if (similar) {
    log(`[cache] semua engine gagal -> pakai hasil mirip "${similar.key}" (${similar.ageMin} menit lalu, skor ${similar.score.toFixed(2)})`)
    return { pageUrl: 'cache', items: similar.items, fromCache: true, engine: 'cache', tried }
  }
  throw new Error(`pencarian gagal: ${errs.join(' | ')}`)
}


export { searchTiktok, setLog }
