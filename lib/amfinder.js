import { ytId, collectYoutube, isYoutubeInput } from './youtube.js'
import { quotaBlockedMinutes, noteDailyQuota } from './tikwm-quota.js'
import { setTimeout as sleep } from 'node:timers/promises'
import { readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'

const AM_HOSTS = [
  'alight.link',
  'alight.to',
  'alight.page.link',
  'alightcreative.page.link',
  'alightmotion.page.link'
]

const AM_SHARE_RE = /alightcreative\.com\/am\/share\//i

const FILE_HOSTS = [
  'drive.google.com',
  'docs.google.com',
  'drive.usercontent.google.com',
  'mediafire.com',
  'dropbox.com',
  'mega.nz',
  'sfile.mobi',
  'wetransfer.com',
  'apkdownload',
  'github.com',
  'gitlab.com'
]

const SOCIAL_HOSTS = [
  'tiktok.com',
  'instagram.com',
  'facebook.com',
  'youtube.com',
  'twitter.com',
  'x.com',
  't.me',
  'telegram.me',
  'wa.me',
  'whatsapp.com',
  'lynk.id',
  'linktr.ee',
  'bio.link',
  'heylink.me',
  'stan.store',
  's.id',
  'soc12.my.id'
]

const MARKET_HOSTS = [
  'sociabuzz.com',
  'lynk.id',
  'trakteer.id',
  'ko-fi.com',
  'gumroad.com',
  'mayar.id',
  'saweria.co',
  'kirimin.id',
  'shopee.co.id',
  'tokopedia.com'
]

const LINKTREE_HOSTS = [
  'lynk.id',
  'linktr.ee',
  'bio.link',
  'heylink.me',
  'about.me',
  'stan.store',
  's.id',
  'cutt.ly',
  'bit.ly',
  'tinyurl.com',
  'linktree.com',
  'taplink.cc',
  'soc12.my.id',
  'sociabuzz.com',
  'msha.ke',
  'campsite.bio',
  'lnk.bio',
  'beacons.ai',
  'direct.me',
  'vsco.co',
  'carrd.co'
]

const URL_RE =
  /https?:\/\/[^\s"'<>()[\]{}\\]+/gi

const T0 = Date.now()
const log = (...a) =>
  process.stderr.write(`[${((Date.now() - T0) / 1000).toFixed(1)}s] ` + a.join(' ') + '\n')

function cleanUrl(u) {
  if (!u) return null
  let s = u.replace(/[.,;:!?)'"»”]+$/, '')
  s = s.replace(/&amp;/g, '&')
  const dblWa = s.match(/(?:https?:\/\/(?:www\.)?whatsapp\.com\/channel\/)+([A-Za-z0-9_-]{10,})/i)
  if (dblWa) {
    s = `https://whatsapp.com/channel/${dblWa[1]}`
  }
  return s
}

function decodeEntities(str) {
  if (!str) return str
  let out = String(str)
  out = out.replace(/&#x([0-9a-f]+);/gi, (m, h) => {
    try { return String.fromCodePoint(parseInt(h, 16)) } catch { return m }
  })
  out = out.replace(/&#(\d+);/g, (m, d) => {
    try { return String.fromCodePoint(Number(d)) } catch { return m }
  })
  out = out
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
  return out
}

// Musik dari embed TikTok (musicInfos) maupun fallback tikwm (music_info).
// Cover ikut dibawa karena sudah ada di respons yang sama (0 request tambahan).
function musicOf(raw) {
  if (!raw || typeof raw !== 'object') return null
  const idRaw = String(raw.musicId || raw.id || '').trim()
  const id = /^\d{5,25}$/.test(idRaw) ? idRaw : null
  const clean = (value, max) =>
    (typeof value === 'string' ? decodeEntities(value) : '')
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, max)
  const title = clean(raw.musicName || raw.title, 120)
  const author = clean(raw.authorName || raw.author, 80)
  const play = Array.isArray(raw.playUrl) ? raw.playUrl[0] : raw.play || raw.playUrl
  const playUrl = typeof play === 'string' && /^https:\/\//.test(play) ? play : null
  const covers = Array.isArray(raw.covers) ? raw.covers : []
  const coverRaw =
    typeof raw.cover === 'string' ? raw.cover : covers.find(value => typeof value === 'string')
  const cover = typeof coverRaw === 'string' && /^https:\/\//.test(coverRaw) ? coverRaw : null
  if (!id && !title && !author && !playUrl && !cover) return null
  return { id, title, author, original: !!raw.original, cover, playUrl }
}

function normalizeLinks(text) {
  let s = String(text || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/g, '')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')

  // 1. Normalisasi URL yang di-spasi oleh kreator (mis. https : // www . youtube . com / @user)
  s = s.replace(
    /\b(https?)\s*:\s*\/\/\s*([A-Za-z0-9_.-]+(?:\s*\.\s*[A-Za-z0-9_.-]+)+)(\s*\/\s*[^\s<>"'`]*)?/gi,
    (m, proto, host, p) => {
      const cleanHost = host.replace(/\s+/g, '')
      const cleanPath = p ? p.replace(/\s+/g, '') : ''
      return proto + '://' + cleanHost + cleanPath
    }
  )

  // 2. Normalisasi awalan https://
  s = s.replace(/\b(https?)(?:\s*[:：]\s*|\s+)?\/{1,2}/gi, '$1://')

  return s
}

const TELEGRAM_NOISE = new Set([
  'joinchat',
  'addstickers',
  'share',
  'iv',
  'channel',
  'saluran',
  'group',
  'grup',
  'preset',
  'alight',
  'motion',
  'edit',
  'admin',
  'link',
  'video',
  'phone',
  'message',
  'ssage',
  'support',
  'contact',
  'account',
  'profile',
  'privacy',
  'terms',
  'login',
  'about'
])

function isValidTgUsername(name) {
  if (!name || name.length < 4 || name.length > 32) return false
  if (!/^[A-Za-z0-9_]+$/.test(name)) return false
  if (TELEGRAM_NOISE.has(name.toLowerCase())) return false
  return true
}

function extractTelegramChannels(text) {
  if (!text) return []
  const out = new Set()

  // 1. Direct URLs (dengan atau tanpa https://)
  for (const m of text.matchAll(
    /(?:^|[\s({[<"'])((?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/([A-Za-z0-9_]{4,}))/gi
  )) {
    const ch = m[2]
    if (isValidTgUsername(ch)) {
      out.add(`https://t.me/${ch}`)
    }
  }

  // 2. Mention dengan prefix tg/tele/telegram/tme pada teks user (bukan script HTML besar)
  if (text.length < 12000 && !text.includes('<script')) {
    const prefixPattern =
      /(?<![A-Za-z0-9_])(?:(?:tele(?:gram)?|tg|tme|t\.me)\s*(?:channel|ch|saluran|group|grup|username|user|kontak|contact)?|(?:channel|ch|saluran|group|grup)\s*(?:tele(?:gram)?|tg))(?![A-Za-z0-9_])\s*[:|=|>~-]*\s*(@?[A-Za-z0-9_]{4,}(?:\s*(?:[,&/|+]|\s+(?:dan|and|or)\s+)\s*@?[A-Za-z0-9_]{4,})*)/gi

    for (const m of text.matchAll(prefixPattern)) {
      const handleChain = m[1]
      const handles = handleChain.match(/@?([A-Za-z0-9_]{4,})/g) || []
      for (let h of handles) {
        h = h.replace(/^@/, '')
        if (isValidTgUsername(h)) {
          out.add(`https://t.me/${h}`)
        }
      }
    }
  }

  return [...out]
}

function extractLinks(text) {
  if (!text) return []
  const flat = normalizeLinks(text)
  const out = new Set()
  for (const m of flat.matchAll(URL_RE)) {
    const u = cleanUrl(m[0])
    if (u) out.add(u)
  }
  for (const m of flat.matchAll(
    /(?:^|[\s({[>])((?:www\.)?(?:alight\.(?:link|to)\/[A-Za-z0-9_-]+|alightcreative\.com\/am\/share\/[^\s"'<>]+))/gi
  )) {
    out.add(cleanUrl('https://' + m[1]))
  }

  // Telegram channels & handles
  for (const u of extractTelegramChannels(flat)) {
    out.add(u)
  }

  // Saluran WhatsApp seperti "whatsapp.com/channel/0029Va..."
  for (const m of flat.matchAll(/(?:^|[\s({[>])(?:https?:\/\/)?(?:www\.)?whatsapp\.com\/channel\/([A-Za-z0-9_-]{10,})/gi)) {
    const u = cleanUrl('https://whatsapp.com/channel/' + m[1])
    if (u) out.add(u)
  }

  return [...out].filter(Boolean)
}

const CONTEXT_CORE = [
  'presetalightmotion',
  'alightmotionpreset',
  'presetdibawah5mb',
  'presetxml',
  'preset5mb',
  'presetam',
  'am5mb',
  'amxml',
  'alightmotion',
  'alighmotion',
  'ampreset',
  'amedit',
  'alightmotiontutorial',
  'alightmotionedits',
  'alightmotionpro'
]

const CONTEXT_SUPPORT = [
  'preset',
  '5mb',
  'dibawah5mb',
  'bawah5mb',
  'xml',
  'alight',
  'velocity',
  'jedagjedug',
  'jedugalighmotion',
  'jedug',
  'amprem',
  'coloring',
  'shake'
]

function videoContext(...parts) {
  const raw = parts
    .flat()
    .filter(Boolean)
    .join('\n')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
  const hay = raw.replace(/[#@]/g, ' ').replace(/[\s_-]+/g, '')
  const has = k => hay.includes(k)
  const core = CONTEXT_CORE.filter(has)
  const support = CONTEXT_SUPPORT.filter(has)
  if (/\b(?:am|jj|qr)\b/i.test(raw) && !support.includes('am')) support.push('am')
  const level = core.length ? 'core' : support.length ? 'support' : 'none'
  return { level, matched: [...new Set([...core, ...support])].slice(0, 8) }
}

async function http(url, opts = {}) {
  const res = await fetch(url, {
    redirect: opts.redirect || 'follow',
    headers: {
      'User-Agent': opts.ua || UA,
      Accept: opts.accept || 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9',
      Referer: opts.referer || 'https://www.tiktok.com/'
    },
    signal: AbortSignal.timeout(opts.timeout || 20000)
  })
  return res
}

async function curlText(url, opts = {}) {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const run = promisify(execFile)
  const isLinktree = /linktr\.ee/i.test(url)
  const maxTime = String(Math.floor((opts.timeout || 20000) / 1000))
  try {
    const args = ['-sSL', '--max-time', maxTime]
    if (!isLinktree) {
      args.push('-A', opts.ua || UA)
      args.push('-H', 'Accept-Language: en-US,en;q=0.9')
      args.push('-H', `Referer: ${opts.referer || 'https://www.tiktok.com/'}`)
    }
    args.push(url)
    const { stdout } = await run('curl', args, { maxBuffer: 12 * 1024 * 1024 })
    if (stdout && stdout.length > 50) return stdout
    const { stdout: bareOut } = await run('curl', ['-sSL', '--max-time', maxTime, url], {
      maxBuffer: 12 * 1024 * 1024
    })
    return bareOut || null
  } catch {
    try {
      const { stdout: bareOut } = await run('curl', ['-sSL', '--max-time', maxTime, url], {
        maxBuffer: 12 * 1024 * 1024
      })
      return bareOut || null
    } catch {
      return null
    }
  }
}

async function text(url, opts = {}) {
  try {
    const res = await http(url, opts)
    const body = await res.text()
    if (!opts.noFallback && (res.status >= 400 || !body || !body.trim())) {
      const fallback = await curlText(url, opts)
      if (fallback) return { status: 200, body: fallback, fallback: true }
    }
    return { status: res.status, body }
  } catch (e) {
    if (opts.noFallback) throw e
    const fallback = await curlText(url, opts)
    if (fallback) return { status: 200, body: fallback, fallback: true }
    throw e
  }
}

async function resolveChain(url, max = 8) {
  let cur = url
  const chain = []
  const amFound = []
  let lastHttp = url

  const note = u => {
    if (!u) return
    const s = String(u)
    const m = s.match(/https?:\/\/alightcreative\.com\/am\/share\/[^\s"'<>;]+/i)
    if (m) {
      amFound.push(m[0])
      return
    }
    if (/^https?:/i.test(s) && hostIn(s, AM_HOSTS)) amFound.push(s.split(/[?#]/)[0])
  }

  note(url)

  for (let i = 0; i < max; i++) {
    let res
    try {
      res = await http(cur, { redirect: 'manual', timeout: 12000 })
    } catch {
      break
    }
    if (res.status >= 300 && res.status < 400) {
      let loc = res.headers.get('location')
      if (!loc) break
      if (loc.startsWith('intent://')) {
        const decoded = decodeURIComponent(loc)
        note(decoded)
        const embedded = decoded.match(
          /https?:\/\/alightcreative\.com\/am\/share\/[^\s"'<>;]+/i
        )
        loc = embedded ? embedded[0] : null
        if (!loc) break
      }
      if (!/^https?:/i.test(loc)) break
      cur = new URL(loc, cur).href
      chain.push(cur)
      note(cur)
      if (AM_SHARE_RE.test(cur)) {
        lastHttp = cur
        break
      }
      continue
    }
    lastHttp = cur
    note(cur)
    break
  }

  note(lastHttp)
  const share = amFound.find(x => AM_SHARE_RE.test(x))
  const amUrl = share || amFound[amFound.length - 1] || null
  return { finalUrl: lastHttp, amUrl, chain }
}

function hostOf(u) {
  try {
    return new URL(u).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return ''
  }
}

function hostIn(u, list) {
  const h = hostOf(u)
  if (!h) return false
  return list.some(x => h === x || h.endsWith('.' + x))
}

function isAmUrl(u) {
  if (!u) return false
  if (AM_SHARE_RE.test(u)) return true
  return hostIn(u, AM_HOSTS)
}

function isFileUrl(u) {
  // Halaman media sosial / link-in-bio jangan dianggap file walaupun pathnya
  // kebetulan berakhiran .xml — mis. linktr.ee/lunaaa.xml itu username Linktree.
  if (isLinktree(u) || isSocialUrl(u)) return false
  if (hostIn(u, FILE_HOSTS)) return true
  return /\.(xml|zip|ampreset|json)(\?|$)/i.test(u)
}

function isSocialUrl(u) {
  return hostIn(u, SOCIAL_HOSTS)
}

function isLinktree(u) {
  return hostIn(u, LINKTREE_HOSTS)
}

function isNoiseUrl(u) {
  const h = hostOf(u)
  if (h.includes('tiktokcdn') || h.endsWith('.ttwstatic.com') || h.endsWith('.tiktokv.com')) {
    return true
  }
  if (/\.(png|jpe?g|webp|gif|svg|ico|woff2?|ttf|otf|mp4|mp3|css|js|mjs)(\?|$)/i.test(u)) {
    return true
  }
  if (/^https?:\/\/(apis|static|img|images|assets|sf16|lf16|sf6|lf6)\./i.test(u)) return true
  if (hostIn(u, ['t.me', 'telegram.me'])) {
    const raw = u.split(/[?#]/)[0].replace(/^https?:\/\/(?:www\.)?(?:t\.me|telegram\.me)\/(?:s\/)?/i, '').replace(/^\/+|\/+$/g, '')
    if (!isValidTgUsername(raw)) return true
  }
  return hostIn(u, [
    'ttwstatic.com',
    'tiktokv.com',
    'tiktokcdn.com',
    'tiktok.com',
    'snssdk.com',
    'bytedance.com',
    'byteimg.com',
    'googleapis.com',
    'gstatic.com',
    'google-analytics.com',
    'doubleclick.net',
    'facebook.net',
    'fbcdn.net',
    'apple.com',
    'w3.org',
    'schema.org',
    'cloudflare.com',
    'jsdelivr.net',
    'unpkg.com',
    'socket.io',
    'amazonaws.com',
    'appsflyer.com',
    'branch.io',
    'sentry.io',
    'newrelic.com',
    'crashlytics.com'
  ])
}

function extractVideoId(input) {
  const s = String(input).trim()
  if (/^\d{15,}$/.test(s)) return s
  const pats = [
    /\/video\/(\d{15,})/,
    /\/v\/(\d{15,})/,
    /\/share\/video\/(\d{15,})/,
    /[?&](?:item_id|share_item_id|aweme_id)=(\d{15,})/,
    /\/(\d{15,})(?:\?|$)/
  ]
  for (const p of pats) {
    const m = s.match(p)
    if (m) return m[1]
  }
  return null
}

async function resolveTiktokUrl(input) {
  const direct = extractVideoId(input)
  if (/^https?:\/\//i.test(input) === false && direct) {
    return { videoId: direct, canonical: null }
  }
  let start = input
  if (!/^https?:\/\//i.test(start)) start = 'https://' + start
  let cur = start
  for (let i = 0; i < 6; i++) {
    const id = extractVideoId(cur)
    if (id && /tiktok\.com/i.test(cur)) {
      const m = cur.match(/\/@([^/?#]+)\//)
      return { videoId: id, canonical: m ? `https://www.tiktok.com/@${m[1]}/video/${id}` : null }
    }
    let res
    try {
      res = await http(cur, { redirect: 'manual', timeout: 15000 })
    } catch {
      break
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location')
      if (!loc) break
      cur = new URL(loc, cur).href
      continue
    }
    const id2 = extractVideoId(cur)
    if (id2) {
      const m = cur.match(/\/@([^/?#]+)\//)
      return { videoId: id2, canonical: m ? `https://www.tiktok.com/@${m[1]}/video/${id2}` : null }
    }
    // Domain pendek non-TikTok (mis. tt.site) bisa mengalihkan lewat HTML/JS, bukan header 30x.
    // Cari URL video TikTok di isi halaman.
    if (!/tiktok\.com/i.test(cur)) {
      try {
        const html = (await res.text()).slice(0, 200000)
        const hit = html.match(/https?:\/\/(?:www\.)?tiktok\.com\/@([^/"'\s<>\\]+)\/(?:video|photo)\/(\d{15,})/i)
        if (hit) {
          return { videoId: hit[2], canonical: `https://www.tiktok.com/@${hit[1]}/video/${hit[2]}` }
        }
        const next = html.match(/https?:\/\/(?:vt|vm|www)\.tiktok\.com\/[A-Za-z0-9_\-/]+/i)
        if (next) {
          cur = next[0]
          continue
        }
      } catch {}
    }
    break
  }
  const fallbackId = extractVideoId(cur) || direct
  if (!fallbackId) throw new Error('gagal resolve video id dari url')
  const m2 = String(cur).match(/\/@([^/?#]+)\//)
  return {
    videoId: fallbackId,
    canonical: m2 ? `https://www.tiktok.com/@${m2[1]}/video/${fallbackId}` : null
  }
}

function parseFrontity(html) {
  const m = html.match(
    /<script[^>]*id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/
  )
  if (!m) return null
  try {
    return JSON.parse(m[1])
  } catch {
    return null
  }
}

async function getCleanPlayUrl(url) {
  if (!url) return null
  // Kuota harian tikwm habis: request ini sudah pasti ditolak, jadi jangan
  // dibuang. Tanpa ini tiap paste link membuang 1 request sia-sia.
  const sisa = quotaBlockedMinutes()
  if (sisa) {
    log(`      play tanpa watermark: lewat (kuota tikwm habis, ${sisa} menit lagi)`)
    return null
  }
  try {
    const res = await http(`https://tikwm.com/api/?url=${encodeURIComponent(url)}&hd=1`, {
      timeout: 7000,
      referer: 'https://tikwm.com/'
    })
    if (!res.ok) return null
    const j = await res.json()
    if (j?.code !== 0 || !j.data?.play) {
      if (noteDailyQuota(j?.msg)) {
        log('      play tanpa watermark: kuota harian tikwm habis, tahan sampai pulih')
      }
      return null
    }
    const play = j.data.play
    if (!/^https:\/\//.test(play)) return null
    log('      play tanpa watermark: ok')
    return play
  } catch (e) {
    log('      play tanpa watermark: lewat')
    return null
  }
}

async function getVideoInfo(videoId, attempts = 1) {
  let lastError = 'embed gagal'
  for (let i = 0; i < attempts; i++) {
    if (i) await sleep(400)
    let res
    try {
      res = await text(`https://www.tiktok.com/embed/v2/${videoId}`, {
        accept: 'text/html,application/json',
        timeout: 5500,
        noFallback: true
      })
    } catch (e) {
      lastError = `embed timeout (${e.name || e.message})`
      continue
    }
    const st = parseFrontity(res.body)
    if (!st) {
      lastError = `embed gagal (status ${res.status})`
      if (res.status === 200 || res.status === 503 || res.status === 403) break
      continue
    }
    const key = Object.keys(st.source?.data || {}).find(k => k.includes(videoId))
    const node = key ? st.source.data[key] : null
    const v = node?.videoData
    if (!v) return { error: `video tidak tersedia (code ${node?.customErrorCode ?? '?'})` }
    return {
      id: v.itemInfos?.id || videoId,
      description: v.itemInfos?.text || '',
      createTime: v.itemInfos?.createTime || null,
      commentCount: v.itemInfos?.commentCount ?? null,
      diggCount: v.itemInfos?.diggCount ?? null,
      playCount: v.itemInfos?.playCount ?? null,
      shareCount: v.itemInfos?.shareCount ?? null,
      author: {
        uniqueId: v.authorInfos?.uniqueId || '',
        nickname: v.authorInfos?.nickName || '',
        bio: v.authorInfos?.signature || '',
        secUid: v.authorInfos?.secUid || ''
      },
      avatar: v.authorInfos?.covers?.[0] || '',
      cover: v.itemInfos?.covers?.[0] || '',
      playUrl: v.itemInfos?.video?.urls?.[0] || '',
      width: v.itemInfos?.video?.videoMeta?.width || 0,
      height: v.itemInfos?.video?.videoMeta?.height || 0,
      music: musicOf(v.musicInfos)
    }
  }
  return { error: lastError }
}

/**
 * Fallback info video lewat tikwm saat endpoint embed kena WAF (503).
 * Mengembalikan deskripsi (judul), uniqueId, nickname, dan play tanpa watermark
 * dalam satu request, supaya deteksi konteks & ekstraksi link dari deskripsi tetap
 * jalan walau embed gagal. URL sengaja format @/video/<id> — format itu yang
 * paling andal di tikwm.
 */
async function getVideoInfoTikwm(videoId, attempts = 3) {
  // Kuota harian tikwm habis: percobaan pertama saja sudah pasti ditolak, dan
  // loop-nya mencoba 3 kali dengan jeda 1,2 detik — murni membuang request
  // sekaligus bikin hasil pencarian lambat. Berhenti sebelum mulai.
  const sisa = quotaBlockedMinutes()
  if (sisa) {
    log(`      tikwm: lewati (kuota harian habis, ${sisa} menit lagi)`)
    return null
  }
  const url =
    'https://tikwm.com/api/?url=' + encodeURIComponent(`https://www.tiktok.com/@/video/${videoId}`)
  let lastNote = ''
  for (let i = 0; i < attempts; i++) {
    if (i) {
      // tikwm free tier: 1 request/detik, tunggu sebelum coba lagi
      log(`      tikwm: ${lastNote || 'gagal'}, coba lagi...`)
      await sleep(1200)
    }
    try {
      const res = await http(url, { timeout: 9000, referer: 'https://tikwm.com/' })
      if (!res.ok) {
        lastNote = `http ${res.status}`
        continue
      }
      const j = await res.json()
      if (j?.code !== 0 || !j.data) {
        lastNote = `code ${j?.code ?? '?'} ${j?.msg || ''}`.trim()
        // Kuota harian habis, bukan cuma batas per-detik: hentikan percobaan
        // dan tandai supaya find berikutnya tidak memanggil tikwm sama sekali.
        if (noteDailyQuota(j?.msg)) {
          log('      tikwm: kuota harian habis — hasil video tanpa statistik dulu')
          return null
        }
        continue
      }
      const d = j.data
      const a = d.author || {}
      // Bentuknya sengaja disamakan dengan jalur embed, supaya pemanggil bisa
      // mengisi field apa pun yang kosong tanpa perlu peduli asalnya. tikwm
      // menyediakan statistik, cover, dan avatar — tanpa ini bagian video-meta
      // di halaman hasil cuma menyisakan "Account" dan "Comments".
      return {
        id: typeof d.id === 'string' && d.id ? d.id : videoId,
        description: typeof d.title === 'string' ? d.title.trim() : '',
        createTime: d.create_time || null,
        commentCount: d.comment_count ?? null,
        diggCount: d.digg_count ?? null,
        playCount: d.play_count ?? null,
        shareCount: d.share_count ?? null,
        author: {
          uniqueId: a.unique_id || '',
          nickname: a.nickname || '',
          // tikwm tidak mengembalikan signature maupun secUid
          bio: '',
          secUid: ''
        },
        avatar: a.avatar || '',
        cover: d.cover || d.origin_cover || '',
        playUrl: typeof d.play === 'string' && /^https:\/\//.test(d.play) ? d.play : '',
        width: 0,
        height: 0,
        music: musicOf(d.music_info)
      }
    } catch (e) {
      lastNote = e.name || e.message
    }
  }
  log('      tikwm: gagal setelah', attempts, 'percobaan —', lastNote)
  return null
}

function parseUniversal(html) {
  const m = html.match(
    /<script id="__UNIVERSAL_DATA_FOR_REHYDRATION__" type="application\/json">([\s\S]*?)<\/script>/
  )
  if (!m) return null
  try {
    return JSON.parse(m[1])
  } catch {
    return null
  }
}

async function getProfile(uniqueId) {
  if (!uniqueId) return { links: [] }
  try {
    const { body } = await text(`https://www.tiktok.com/@${uniqueId}`, {
      referer: 'https://www.tiktok.com/'
    })
    const uni = parseUniversal(body)
    const user = uni?.__DEFAULT_SCOPE__?.['webapp.user-detail']?.userInfo?.user || {}
    let bioLink = null
    const bm = body.match(/"bioLink":\{"link":"([^"]+)"/)
    if (bm) {
      const raw = bm[1].replace(/\\u002F/g, '/')
      // Beberapa akar pakai teks rusak seperti "https,@user_tiktok.com"
      // yang bukan URL valid — jangan dianggap link.
      try {
        const parsed = new URL(raw)
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') bioLink = raw
      } catch {
        /* bukan URL valid, abaikan */
      }
    }
    const signature = user.signature || ''
    const sigLinks = extractLinks(signature)
    const links = extractLinks(body).filter(
      u => !isNoiseUrl(u) && !/youtube|instagram|twitter|x\.com/i.test(u)
    )
    return {
      bio: signature,
      nickname: user.nickname || '',
      bioLink,
      links: [...new Set([...(bioLink ? [bioLink] : []), ...sigLinks, ...links])]
    }
  } catch (e) {
    return { links: [], error: e.message }
  }
}

async function getComments(videoId, author = '', maxPages = 4) {
  const all = []
  let cursor = 0
  for (let p = 0; p < maxPages; p++) {
    const q = new URLSearchParams({
      device_id: '7000000000000000001',
      aweme_id: videoId,
      count: '50',
      cursor: String(cursor),
      aid: '1233',
      app_language: 'en',
      device_platform: 'android',
      os_version: '29',
      region: 'ID'
    })
    try {
      const res = await http(`https://www.tiktok.com/api/comment/list/?${q}`, {
        accept: 'application/json',
        timeout: 15000
      })
      const body = await res.text()
      if (!body) break
      const j = JSON.parse(body)
      // TikTok balikin `comments: null` (dengan status_code 0) kalau pembuat
      // mematikan kolom komentar. `comments: []` artinya video emang lagi
      // sepi komentar. Keduanya beda buat user, jadi jangan disamain.
      if (j.comments === null) return { items: all, disabled: true }
      const list = j.comments || []
      for (const c of list) {
        const user = c.user?.unique_id || ''
        all.push({
          text: decodeEntities(c.text || ''),
          user,
          pinned: c.author_pin === true,
          diggCount: c.digg_count || 0,
          cid: c.cid || '',
          replyCount: c.reply_comment_total ?? c.reply_count ?? 0,
          byAuthor: !!author && user === author
        })
      }
      if (!j.has_more) break
      if (!list.length) break
      cursor = j.cursor ?? cursor + 50
      await sleep(350)
    } catch {
      break
    }
  }
  all.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.diggCount - a.diggCount)
  return { items: all, disabled: false }
}

const REPLY_UA =
  'com.zhiliaoapp.musically/300000 (Linux; U; Android 13; id_ID; M2101K6G; Build/TKQ1.220829.002; Cronet/TTNetVersion:b4d74d55 2023-02-16 QuicVersion:41928d6a 2023-01-30)'

const REPLY_Q = {
  device_id: '7185643774736387594',
  iid: '7129847366169418245',
  version_code: '300000',
  aid: '1180',
  device_platform: 'android',
  channel: 'googleplay',
  app_name: 'musically',
  os_api: '33',
  os_version: '13',
  os_name: 'Android',
  device_type: 'Redmi Note 10',
  resolution: '1080*2400',
  language: 'en'
}

async function getReplies(videoId, cid, maxPages = 2) {
  const out = []
  let cursor = 0
  for (let p = 0; p < maxPages; p++) {
    const q = new URLSearchParams({
      ...REPLY_Q,
      aweme_id: videoId,
      comment_id: String(cid),
      cursor: String(cursor),
      count: '20'
    })
    try {
      const res = await http(`https://api16.tiktokv.com/aweme/v1/comment/list/reply/?${q}`, {
        accept: 'application/json',
        ua: REPLY_UA,
        referer: 'https://www.tiktok.com/',
        timeout: 15000
      })
      const body = await res.text()
      if (!body) break
      const j = JSON.parse(body)
      if (j.status_code && j.status_code !== 0) break
      const list = j.comments || []
      for (const c of list) {
        out.push({
          text: decodeEntities(c.text || ''),
          user: c.user?.unique_id || '',
          pinned: false,
          diggCount: c.digg_count || 0,
          reply: true
        })
      }
      if (!j.has_more || !list.length) break
      cursor = j.cursor ?? cursor + 20
      await sleep(250)
    } catch {
      break
    }
  }
  return out
}

function getReplyParents(comments, maxParents = 25) {
  return comments
    .filter(c => c.cid && c.replyCount > 0)
    .sort(
      (a, b) =>
        Number(b.byAuthor) - Number(a.byAuthor) ||
        Number(b.pinned) - Number(a.pinned) ||
        b.diggCount - a.diggCount
    )
    .slice(0, maxParents)
}

const THUMB_QUALITY = { large: 0, med: 1, medium: 1, small: 2, tiny: 3 }
const THUMB_RE =
  /(?:https?:)?\/\/firebasestorage\.googleapis\.com(?::\d+)?\/[^\s"'<>]*thumb(?:-\w+)?\.jpg(?:\?[^\s"'<>]*)?/i
const THUMB_ALL = new RegExp(THUMB_RE.source, 'gi')
const normThumb = u => {
  if (!u) return u
  return (u.startsWith('//') ? 'https:' + u : u).replace(/\\+$/, '')
}

function thumbQuality(u) {
  const key = String(u).match(/thumb(?:-(\w+))?\.jpg/i)?.[1]?.toLowerCase() || ''
  return key in THUMB_QUALITY ? THUMB_QUALITY[key] : 9
}

async function getShareInfo(url) {
  try {
    const { status, body } = await text(url, { timeout: 15000 })
    const m = body.match(/<title>([\s\S]*?)<\/title>/i)
    const rawTitle = m ? m[1] : ''
    const title = rawTitle
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/ - Alight Motion Project$/i, '')
    const flat = body.replace(/\\\//g, '/').replace(/&amp;/g, '&')
    const visible = flat.replace(/<!--[\s\S]*?-->/g, ' ')
    const shown = normThumb(
      visible.match(/<img[^>]*class=["'][^"']*\bthumb\b[^"']*["'][^>]*src=["']([^"']+)["']/i)?.[1]
    )
    const og = normThumb(
      visible.match(/<meta[^>]*property=["']og:image["'][^>]*content=["']([^"']+)["']/i)?.[1]
    )
    const found = [...new Set([...flat.matchAll(THUMB_ALL)].map(x => normThumb(x[0])))].sort(
      (a, b) => thumbQuality(a) - thumbQuality(b)
    )
    const thumbs = [...new Set([shown, og, ...found].filter(u => u && THUMB_RE.test(u)))]
    const isAmPage =
      /property=["']og:site_name["'][^>]*content=["']Alight Motion["']/i.test(visible) ||
      /alight motion (package|project)/i.test(visible) ||
      /\balight motion\b/i.test(rawTitle)
    const rateLimited = status === 401 || status === 403 || status === 429
    const valid =
      status >= 500
        ? null
        : isAmPage && ((status >= 200 && status < 400) || rateLimited)
          ? true
          : false
    return { title: title || null, thumb: thumbs[0] || null, thumbs, valid }
  } catch {
    return { title: null, thumb: null, thumbs: [], valid: null }
  }
}

async function getShareTitle(url) {
  return (await getShareInfo(url)).title
}

function gcdRatio(w, h) {
  if (!w || !h || w <= 0 || h <= 0) return null
  const gcd = (a, b) => (b ? gcd(b, a % b) : a)
  const d = gcd(w, h)
  return `${w / d}:${h / d}`
}

function humanSize(bytes) {
  if (!bytes && bytes !== 0) return null
  const unit = ['B', 'KB', 'MB', 'GB']
  let n = bytes
  let i = 0
  while (n >= 1024 && i < unit.length - 1) {
    n /= 1024
    i++
  }
  return i === 0 ? `${Math.round(n)} B` : `${n.toFixed(1)} ${unit[i]}`
}

async function getFileTitle(url) {
  try {
    const { body } = await text(url, { timeout: 12000 })
    const m = body.match(/<title>([\s\S]*?)<\/title>/i)
    if (!m) return null
    const t = m[1].replace(/\s+/g, ' ').trim().replace(/\s+-\s+(Google Drive|MediaFire|Dropbox|Mega)\s*$/i, '')
    return t || null
  } catch {
    return null
  }
}

async function getDriveFileInfo(url) {
  const id = String(url).match(/\/file\/d\/([\w-]{10,})/)?.[1]
  if (!id) return null
  try {
    const res = await http(
      `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`,
      { accept: '*/*', timeout: 25000, referer: 'https://drive.google.com/' }
    )
    if (!res.ok) return null
    const ct = res.headers.get('content-type') || ''
    if (ct.includes('text/html')) return null
    const declared = Number(res.headers.get('content-length') || 0)
    if (declared > 8 * 1024 * 1024) return { sizeBytes: declared, sceneTitle: null, isAm: null }
    const buf = Buffer.from(await res.arrayBuffer())
    const head = buf.subarray(0, 8192).toString('utf8')
    const scene = head.match(/<scene[^>]*\stitle="([^"]*)"/)
    const sceneTag = head.match(/<scene\s[^>]*>/)
    const w = Number(sceneTag?.[0].match(/\swidth="(\d+)"/)?.[1] || 0)
    const h = Number(sceneTag?.[0].match(/\sheight="(\d+)"/)?.[1] || 0)
    const amMark = /<alight[\s>/]/i.test(head) || /<scene[\s>]/i.test(head)
    const isText =
      /xml|text|json|javascript/i.test(ct) ||
      (!buf.subarray(0, 512).includes(0) && /^\s*</.test(head))
    const isAm = amMark ? true : isText && !/\.ampreset(\?|$)/i.test(url) ? false : null
    return {
      sizeBytes: declared || buf.length,
      sceneTitle: scene ? scene[1] : null,
      ratio: gcdRatio(w, h),
      isAm
    }
  } catch {
    return null
  }
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let i = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++
      out[idx] = await fn(items[idx], idx)
    }
  })
  await Promise.all(workers)
  return out
}

function sourceLabel(kind, extra) {
  if (kind === 'description') return 'description'
  if (kind === 'bio') return 'bio'
  if (kind === 'bioLink') return 'bioLink'
  if (kind === 'comment') return `comment${extra?.pinned ? ':pinned' : ''}`
  return kind
}

// Link marketplace preset (berbayar) dari bio/komentar. Dipakai buat
// menjelaskan kenapa preset tidak ditemukan padahal videonya menandai preset.
function marketLinksOf (collected) {
  const out = []
  for (const x of collected) {
    if (hostIn(x.url, MARKET_HOSTS) && !out.includes(x.url)) out.push(x.url)
  }
  // Yang paling spesifik (halaman produk) didahulukan daripada domain utama.
  return out.sort((a, b) => b.length - a.length)
}

function collectUrls(node, out = new Set(), depth = 0) {
  if (!node || typeof node !== 'object' || depth > 6) return out
  if (Array.isArray(node)) {
    for (const n of node) collectUrls(n, out, depth + 1)
    return out
  }
  for (const k of ['url', 'href']) {
    const v = node[k]
    if (typeof v === 'string' && /^https?:\/\//i.test(v)) out.add(v)
  }
  for (const [k, v] of Object.entries(node)) {
    if (k === 'url' || k === 'href') continue
    if (v && typeof v === 'object') collectUrls(v, out, depth + 1)
  }
  return out
}

async function harvestLinktree(url) {
  try {
    let body = ''
    if (/linktr\.ee/i.test(url)) {
      body = (await curlText(url, { timeout: 15000 })) || ''
    }
    if (!body) {
      const r = await text(url, { timeout: 15000 })
      body = r?.body || ''
    }
    const nd = body.match(
      /<script id="__NEXT_DATA__" type="application\/json"[^>]*>([\s\S]*?)<\/script>/
    )
    if (nd) {
      try {
        const pp = JSON.parse(nd[1])?.props?.pageProps
        const roots = [pp?.links, pp?.socialLinks, pp?.pinnedLinks, pp?.account?.links].filter(
          Boolean
        )
        const set = new Set()
        roots.forEach(r => collectUrls(r, set))
        const clean = [...set].filter(u => !isNoiseUrl(u) && u !== url)
        if (clean.length) return clean
      } catch {}
    }
    const sh = hostOf(url) || ''
    return extractLinks(body).filter(u => {
      if (u === url) return false
      if (isNoiseUrl(u)) return false
      const h = hostOf(u)
      if (!h) return false
      if (h.endsWith('.internal')) return false
      if (h === sh || h.endsWith('.' + sh)) return false
      return true
    })
  } catch {
    return []
  }
}

const SHARE_HOSTS = ['whatsapp.com', 'wa.me', 't.me', 'telegram.me']

function ogTitle(html) {
  const tag = String(html || '').match(/<meta[^>]*og:title[^>]*>/i)
  const c = tag && tag[0].match(/content=["']([^"']*)["']/i)
  const t = String(html || '').match(/<title[^>]*>([^<]*)<\/title>/i)
  const raw = (c && c[1]) || (t && t[1]) || ''
  return decodeEntities(String(raw).replace(/\s+/g, ' ').trim())
}

function ogImage(html) {
  const tag = String(html || '').match(/<meta[^>]*og:image[^>]*>/i)
  const c = tag && tag[0].match(/content=["']([^"']+)["']/i)
  return c ? decodeEntities(c[1]) : null
}

function noEmoji(str) {
  return String(str || '')
    .replace(/[\u{1F000}-\u{1FFFF}\u{2190}-\u{2BFF}\u{2600}-\u{27BF}\u{FE0E}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function waVariants(u) {
  const s = String(u)
  if (!/^https:\/\/(www\.)?whatsapp\.com\//.test(s)) return [s]
  const alt = s.includes('://www.whatsapp.com')
    ? s.replace('://www.whatsapp.com', '://whatsapp.com')
    : s.replace('://whatsapp.com', '://www.whatsapp.com')
  return [s, alt]
}

async function waPreview(url) {
  for (const u of waVariants(url)) {
    let body = ''
    try {
      const r = await text(u, { timeout: 10000 })
      body = (r && r.body) || ''
    } catch {}
    if (ogTitle(body)) return body
    try {
      const c = await curlText(u, { timeout: 10000 })
      if (c) body = c
    } catch {}
    if (ogTitle(body)) return body
  }
  return ''
}

function shareKind(u) {
  const h = hostOf(u) || ''
  if (h === 'wa.me') return 'chat'
  if (h === 'chat.whatsapp.com') return 'group'
  if (h.includes('whatsapp')) {
    // api.whatsapp.com/send?phone=... sama persis fungsinya dengan wa.me/...
    // yaitu buka chat langsung ke nomor. Bukan saluran — yang saluran cuma
    // path /channel/. Dulu kecemplung ke sini karena cuma ngecek nama host.
    return /\/channel\//i.test(u) ? 'channel' : 'chat'
  }
  return 'telegram'
}

// wa.me/6283xx dan api.whatsapp.com/send?phone=6283xx nunjuk ke chat yang sama.
// Diseragamkan ke wa.me biar gak nongol dobel di hasil.
function normalizeShareUrl(u) {
  let s = String(u || '').trim()
  const dblWa = s.match(/(?:https?:\/\/(?:www\.)?whatsapp\.com\/channel\/)+([A-Za-z0-9_-]{10,})/i)
  if (dblWa) {
    return `https://whatsapp.com/channel/${dblWa[1]}`
  }
  const h = hostOf(s) || ''
  const isChatWa = h === 'wa.me' || (h.includes('whatsapp') && /\/send\b/i.test(s))
  if (!isChatWa) return s
  const m = s.match(/[?&]phone=([0-9]+)/i) || s.match(/wa\.me\/([0-9]+)/i)
  return m ? 'https://wa.me/' + m[1] : s
}

function classifyFileType(url, title = '', category = null) {
  if (isAmUrl(url)) return '5mb'
  if (category && ['5mb', 'xml', 'sound', 'font', 'bahan'].includes(category)) {
    return category
  }
  const t = String(title || '').toLowerCase()
  const u = String(url || '').toLowerCase()

  // 1. Audio / Musik / Sound
  if (
    /\.(mp3|wav|m4a|aac|opus|ogg|flac)(\?|$)/i.test(t) ||
    /\.(mp3|wav|m4a|aac|opus|ogg|flac)(\?|$)/i.test(u) ||
    /\b(sound|musik|audio|lagu|backsound)\b/i.test(t)
  ) {
    return 'sound'
  }

  // 2. Font
  if (
    /\.(ttf|otf|woff2?)(\?|$)/i.test(t) ||
    /\b(font|fonts|huruf)\b/i.test(t)
  ) {
    return 'font'
  }

  // 3. Bahan / Mentahan / Overlay / CC
  if (
    /\.(mp4|mov|png|jpe?g|webp)(\?|$)/i.test(t) ||
    /\b(bahan|overlay|mentahan|cc|filter|preset pack)\b/i.test(t)
  ) {
    return 'bahan'
  }

  // 4. Default untuk file drive/mediafire adalah xml
  return 'xml'
}

function shareLinksOf(others) {
  const seen = new Set()
  const out = []
  for (const o of others) {
    if (!o || !hostIn(o.url, SHARE_HOSTS)) continue
    const url = normalizeShareUrl(o.url)
    if (seen.has(url)) continue
    // Jangan tampilkan chat WA langsung (wa.me) di sumber lain
    if (shareKind(url) === 'chat') continue
    seen.add(url)
    out.push(url)
    if (out.length >= 4) break
  }
  return out
}

async function resolveVtVideoId(url) {
  try {
    const res = await fetch(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(2500) })
    const loc = res.headers.get('location') || ''
    const m = loc.match(/\/video\/(\d+)/)
    return m ? m[1] : null
  } catch {
    return null
  }
}

function extractHints(collected, meta = {}) {
  const hints = new Set()

  // 0. Ambil videoId dan shortCode TikTok jika ada
  if (meta?.videoId) hints.add(String(meta.videoId))
  if (meta?.input) {
    const scMatch = String(meta.input).match(/(?:vt|vm)\.tiktok\.com\/([A-Za-z0-9_-]+)/i)
    if (scMatch) {
      hints.add(scMatch[1])
      hints.add(scMatch[1].toLowerCase())
    }
  }

  // 1. Ambil Google Drive / MediaFire file ID dari link yang sudah ditemukan di komentar/deskripsi
  for (const item of collected || []) {
    const u = item?.url || ''
    const gdriveMatch = u.match(/\/file\/d\/([A-Za-z0-9_-]{15,})/i)
    if (gdriveMatch) hints.add(gdriveMatch[1])

    const mfMatch = u.match(/mediafire\.com\/(?:file|download)\/([A-Za-z0-9_-]{8,})/i)
    if (mfMatch) hints.add(mfMatch[1])
  }

  // 2. Ambil kata kunci judul lagu / deskripsi video (singkirkan URL, hashtag & teks umum)
  const authorWords = new Set([
    'bio',
    'ch',
    'saluran',
    'preset',
    'alight',
    'motion',
    'suara',
    'asli',
    'original',
    'sound',
    'amprem',
    'cr',
    'link'
  ])
  const authorRaw = `${meta?.author || ''} ${meta?.uniqueId || ''} ${meta?.nickname || ''} ${meta?.music?.author || ''}`
  authorRaw
    .replace(/[@_.]+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .forEach(w => {
      if (w.length >= 3) authorWords.add(w.toLowerCase())
    })

  let rawText = `${meta?.title || ''} ${meta?.description || ''} ${meta?.music?.title || ''}`
  rawText = rawText.replace(/https?:\/\/\S+/gi, ' ')
  if (rawText) {
    // Potong berdasarkan pemisah judul lagu umum (| - • / [ ] : ~ × x * +)
    const parts = rawText
      .replace(/#\S+/g, ' ')
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\([^)]*\)/g, ' ')
      .split(/[|\-•/:~×xX*+]/)
      .map(s => s.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim())
      .filter(s => s.length >= 3)

    for (const part of parts) {
      const cleanPart = part.toLowerCase()
      if (
        !/^(preset|alight|motion|dibawah|sound|terbaru|viral|link|video|cek ch|in bio|https?|discord|tiktok)/i.test(
          cleanPart
        ) &&
        !authorWords.has(cleanPart)
      ) {
        hints.add(cleanPart)
      }
    }

    // Kata-kata individual penting
    const words = rawText
      .replace(/#\S+/g, ' ')
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .map(w => w.toLowerCase())
      .filter(
        w =>
          w.length >= 3 &&
          !/^(preset|alight|motion|dibawah|sound|terbaru|viral|link|video|yang|bisa|untuk|versi|menggunakan|original|prst|https?|http|www|com|discord|telegram|whatsapp|linktr|tiktok)$/i.test(
            w
          ) &&
          !w.endsWith('prst') &&
          !authorWords.has(w)
      )

    for (let i = 0; i < words.length - 1; i++) {
      hints.add(`${words[i]} ${words[i + 1]}`)
    }
    words.slice(0, 10).forEach(w => hints.add(w))
  }

  return [...hints].filter(Boolean)
}

async function harvestTelegram(url, hints = [], meta = {}) {
  const m = String(url).match(
    /^https?:\/\/(?:www\.)?(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]{4,})\/?(?:\?.*)?$/i
  )
  if (!m) return null
  const channel = m[1]
  if (/^(?:joinchat|addstickers|share|iv)$/i.test(channel)) return null

  const PRESET_RE =
    /https:\/\/(?:alightcreative\.com\/am\/share\/[^\s"'<>]+|alight\.(?:link|to)\/[A-Za-z0-9_-]+|drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?id=|folderview\?id=)[A-Za-z0-9_-]+[^"<\s]*|docs\.google\.com\/(?:file|document)\/d\/[A-Za-z0-9_-]+[^"<\s]*|mediafire\.com\/(?:file|download)\/[A-Za-z0-9_-]+[^"<\s]*)/gi

  const videoId = meta?.videoId || ''

  const parsePostLinks = postHtml => {
    const links = [...postHtml.matchAll(PRESET_RE)].map(x => cleanUrl(x[0])).filter(Boolean)
    // Ekstrak juga hyperlink inline (<a href="...">)
    for (const am of postHtml.matchAll(/<a\s+(?:[^>]*?\s+)?href="([^"]+)"/gi)) {
      const href = cleanUrl(am[1])
      if (href && (isAmUrl(href) || isFileUrl(href) || isLinktree(href))) {
        links.push(href)
      }
    }
    return [...new Set(links)]
  }

  // PRIORITAS 1: Cari post di Telegram yang memuat search hints
  for (const hint of hints) {
    if (!hint || hint.length < 3) continue
    if (/^(https?|http|www|com|discord|telegram|whatsapp|linktr|tiktok)$/i.test(hint)) continue
    try {
      const qUrl = `https://t.me/s/${channel}?q=${encodeURIComponent(hint)}`
      const { status, body } = await text(qUrl, { timeout: 8000 })
      if (status && status >= 400) continue
      const parts = body.split(/class="[^"]*tgme_widget_message_wrap[^"]*"/)
      if (parts.length <= 1) continue

      let matchedDataPost = null
      const matchedLinks = []
      for (let i = parts.length - 1; i >= 1; i--) {
        const postHtml = parts[i]
        const postText = postHtml.replace(/<[^>]+>/g, ' ').toLowerCase()

        let isMatch = postText.includes(hint.toLowerCase())

        // Jika videoId dicari, periksa juga apakah post memiliki link vt.tiktok.com yang mengarah ke videoId ini
        if (!isMatch && videoId) {
          const vtMatches = [...postHtml.matchAll(/https?:\/\/(?:vt|vm)\.tiktok\.com\/[A-Za-z0-9_-]+/gi)]
          for (const vm of vtMatches) {
            const targetId = await resolveVtVideoId(vm[0])
            if (targetId && targetId === videoId) {
              isMatch = true
              break
            }
          }
        }

        if (isMatch) {
          const dpMatch = postHtml.match(/data-post="([^"]+)"/)
          if (dpMatch && !matchedDataPost) matchedDataPost = dpMatch[1]
          matchedLinks.push(...parsePostLinks(postHtml))
        }
      }

      if (matchedLinks.length > 0) {
        const unique = [...new Set(matchedLinks)]
        log(`      telegram [match "${hint}"]:`, unique.length, 'link')
        return {
          title: ogTitle(body),
          links: unique,
          messageUrl: matchedDataPost ? `https://t.me/${matchedDataPost}` : `https://t.me/${channel}`
        }
      }
    } catch {
      /* coba hint berikutnya */
    }
  }

  // PRIORITAS 2: Cek postingan terbaru channel tanpa parameter ?q=
  // Sangat ampuh bila kata kunci pencarian tidak terindeks tapi postingan ada di recent feed
  try {
    const { status, body } = await text(`https://t.me/s/${channel}`, { timeout: 8000 })
    if (status < 400 && body) {
      const parts = body.split(/class="[^"]*tgme_widget_message_wrap[^"]*"/)
      if (parts.length > 1) {
        let matchedDataPost = null
        const matchedLinks = []
        for (let i = parts.length - 1; i >= 1; i--) {
          const postHtml = parts[i]
          const postText = postHtml.replace(/<[^>]+>/g, ' ').toLowerCase()
          let isMatch = false

          if (videoId) {
            const vtMatches = [...postHtml.matchAll(/https?:\/\/(?:vt|vm)\.tiktok\.com\/[A-Za-z0-9_-]+/gi)]
            for (const vm of vtMatches) {
              const targetId = await resolveVtVideoId(vm[0])
              if (targetId && targetId === videoId) {
                isMatch = true
                break
              }
            }
          }

          if (!isMatch) {
            for (const h of hints) {
              if (h && h.length >= 4 && postText.includes(h.toLowerCase())) {
                isMatch = true
                break
              }
            }
          }

          if (isMatch) {
            const dpMatch = postHtml.match(/data-post="([^"]+)"/)
            if (dpMatch && !matchedDataPost) matchedDataPost = dpMatch[1]
            matchedLinks.push(...parsePostLinks(postHtml))
            break
          }
        }

        if (matchedLinks.length > 0) {
          const unique = [...new Set(matchedLinks)]
          log(`      telegram [feed match]:`, unique.length, 'link')
          return {
            title: ogTitle(body),
            links: unique,
            messageUrl: matchedDataPost ? `https://t.me/${matchedDataPost}` : `https://t.me/${channel}`
          }
        }
      }
    }
  } catch {
    /* fallback diabaikan */
  }

  // Jika tidak ada post yang cocok dengan video, jangan ambil post acak agar tidak salah preset
  return null
}

async function harvestWhatsAppChannel(url, hints = [], meta = {}) {
  const m = String(url).match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]{10,})/i)
  if (!m) return null
  const code = m[1]
  const videoId = meta?.videoId || ''
  const qUrl = `http://127.0.0.1:4040/channel?code=${encodeURIComponent(code)}&videoId=${encodeURIComponent(videoId)}&hints=${encodeURIComponent(hints.join(','))}`

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(qUrl, { signal: AbortSignal.timeout(20000) })
      const json = await res.json()
      if (json.ok && Array.isArray(json.links) && json.links.length > 0) {
        log(`      saluran WA [match]:`, json.links.length, 'link dari', json.channelName || code)
        return {
          title: json.channelName || 'Saluran WhatsApp',
          links: json.links,
          channelName: json.channelName,
          channelAvatar: json.channelAvatar || null,
          channelUrl: url,
          messageUrl: json.messageUrl
        }
      }
      if (json.ok) return null
    } catch {
      if (attempt === 0) {
        await sleep(600)
        continue
      }
    }
  }
  return null
}

const CACHE_FILE = fileURLToPath(new URL('./amfinder.cache.json', import.meta.url))
// Naikkan versi tiap kali bentuk hasil berubah supaya cache lama otomatis
// ditinggalkan. v13: avatar saluran WA via internal bridge Baileys, filter chat wa di shareLinks, perbaikan query saluran.
const CACHE_VER = 'v14'
const CACHE_MAX = 400
const TTL_FOUND = 86400
const TTL_EMPTY = 3600

function loadCache() {
  try {
    const v = JSON.parse(readFileSync(CACHE_FILE, 'utf8'))
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

function stripNulls(v) {
  if (Array.isArray(v)) return v.map(stripNulls).filter(x => x !== null && x !== undefined)
  if (v && typeof v === 'object') {
    const o = {}
    for (const [k, x] of Object.entries(v)) {
      const y = stripNulls(x)
      if (y !== null && y !== undefined) o[k] = y
    }
    return o
  }
  return v
}

function saveCache(cache) {
  try {
    const now = Date.now()
    const entries = Object.entries(cache)
      .filter(([, e]) => e && e.v && now - e.t < (e.ttl || TTL_EMPTY) * 1000)
      .sort((a, b) => b[1].t - a[1].t)
      .slice(0, CACHE_MAX)
    const tmp = CACHE_FILE + '.tmp'
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(entries)))
    renameSync(tmp, CACHE_FILE)
  } catch {
    /* cache bukan kewajiban, gagal tulis diabaikan */
  }
}
async function resolveAndClassify(collected, add, flags, ctx, startPlay, seenUrl = new Set(), meta = {}) {
  let openedTrees = 0
  let channelInfo = null
  if (!collected.some(x => isAmUrl(x.url))) {
    const trees = collected.filter(x => isLinktree(x.url)).map(x => x.url)
    if (trees.length) {
      log('      buka link-in-bio:', trees.length)
      const res = await mapLimit(trees, 4, harvestLinktree)
      res.flat().slice(0, 40).forEach(u => add(u, 'bioLink'))
      openedTrees = trees.length
    }
  }

  const rank = x =>
    isAmUrl(x.url) ? 0 : isFileUrl(x.url) ? 1 : isSocialUrl(x.url) ? 3 : 2

  const allTg = [...new Set(collected.filter(x => hostIn(x.url, ['t.me', 'telegram.me'])).map(x => x.url))]
  allTg.sort((a, b) => {
    const score = u => {
      const name = u.toLowerCase()
      let s = 0
      if (name.includes('preset')) s += 10
      if (name.includes('xml')) s += 5
      if (name.includes('am')) s += 3
      if (meta?.uniqueId && name.includes(meta.uniqueId.toLowerCase())) s += 4
      return s
    }
    return score(b) - score(a)
  })
  const tgUrls = allTg.slice(0, 4)
  const hasAm = collected.some(x => isAmUrl(x.url))
  const hasFile = collected.some(x => isFileUrl(x.url))
  if (tgUrls.length && (!hasAm || !hasFile)) {
    const hints = extractHints(collected, meta)
    log('      buka channel telegram:', tgUrls.length, 'hints:', hints.length)
    const res = await mapLimit(tgUrls, 2, u => harvestTelegram(u, hints, meta))
    res.forEach((r, i) => {
      if (!r) return
      if (!channelInfo) {
        const chName = tgUrls[i].split('/').pop() || ''
        channelInfo = {
          name: r.title ? `${r.title} (@${chName})` : `@${chName}`,
          url: tgUrls[i],
          messageUrl: r.messageUrl || tgUrls[i]
        }
      }
      const fresh = r.links.filter(l => !collected.some(x => x.url === l))
      if (fresh.length) {
        log('      telegram:', fresh.length, 'link preset dari', tgUrls[i])
        fresh.forEach(l => add(l, 'telegram'))
      }
    })
  }

  const waUrls = [
    ...new Set(collected.filter(x => x.url.includes('whatsapp.com/channel/')).map(x => x.url))
  ].slice(0, 2)
  if (waUrls.length && (!collected.some(x => isAmUrl(x.url)) || !collected.some(x => isFileUrl(x.url)))) {
    const hints = extractHints(collected, meta)
    log('      buka saluran whatsapp:', waUrls.length, 'hints:', hints.length)
    const res = await mapLimit(waUrls, 2, u => harvestWhatsAppChannel(u, hints, meta))
    res.forEach((r, i) => {
      if (!r) return
      if (r.title || r.channelName)
        channelInfo = {
          name: r.channelName || r.title,
          url: waUrls[i],
          messageUrl: r.messageUrl || waUrls[i],
          avatar: r.channelAvatar || null
        }
      const fresh = r.links.filter(l => !collected.some(x => x.url === l))
      if (fresh.length) {
        log('      saluran WA:', fresh.length, 'link preset dari', waUrls[i])
        fresh.forEach(l => add(l, 'saluran WA'))
      }
    })
  }

  const ordered = [...collected].sort((a, b) => rank(a) - rank(b))
  const resolveTargets = ordered
    .filter(x => !isFileUrl(x.url) && !isSocialUrl(x.url))
    .slice(0, 15)
    .map(x => x.url)

  if (resolveTargets.length) {
    log('      resolve', resolveTargets.length, 'link...')
    const resolved = await mapLimit(resolveTargets, 5, async u => ({ u, ...(await resolveChain(u)) }))
    for (const r of resolved) {
      const target = r.amUrl || (isAmUrl(r.finalUrl) ? r.finalUrl : null)
      if (!target) continue
      const hit = collected.find(x => x.url === r.u)
      collected.push({
        url: target,
        source: hit?.source || 'unknown',
        detail: hit?.detail || null,
        kind: hit?.kind || 'redirect',
        origin: r.u !== target ? r.u : null,
        pinned: !!hit?.pinned,
        byAuthor: !!hit?.byAuthor,
        digg: hit?.digg || 0
      })
      seenUrl.add(target)
    }
  }

  const preset = []
  const others = []
  const done = new Set()
  for (const x of ordered.concat(collected)) {
    if (done.has(x.url)) continue
    done.add(x.url)
    if (isAmUrl(x.url)) {
      preset.push({
        type: '5mb',
        url: x.origin || x.url,
        resolved: x.url,
        title: null,
        source: x.source,
        detail: x.detail,
        kind: x.kind,
        pinned: !!x.pinned,
        byAuthor: !!x.byAuthor,
        digg: x.digg || 0
      })
    } else if (isFileUrl(x.url)) {
      preset.push({
        type: 'xml',
        url: x.url,
        resolved: x.url,
        title: null,
        source: x.source,
        detail: x.detail,
        kind: x.kind,
        pinned: !!x.pinned,
        byAuthor: !!x.byAuthor,
        digg: x.digg || 0
      })
    } else {
      others.push({ url: x.url, source: x.source, detail: x.detail })
    }
  }

  let droppedInvalid = 0
  if (preset.length) {
    log('      ambil judul + ukuran preset...')
    if (startPlay) startPlay()
    await mapLimit(preset, 4, async p => {
      if (p.type === '5mb') {
        const share = await getShareInfo(p.resolved)
        p.title = share.title
        p.thumb = share.thumb
        p.thumbs = share.thumbs
        p.verified = share.valid === true
        if (share.valid === false) p.dead = true
        return
      }
      const d = await getDriveFileInfo(p.resolved)
      if (d) {
        p.size = humanSize(d.sizeBytes)
        if (d.sceneTitle) p.title = d.sceneTitle
        if (d.ratio) p.ratio = d.ratio
        p.verified = d.isAm === true
        if (d.isAm === false) p.dead = true
      }
      if (!p.title) p.title = await getFileTitle(p.resolved)
    })
    for (const p of preset) {
      if (p.title) p.title = decodeEntities(p.title)
      if (p.type !== '5mb') {
        p.type = classifyFileType(p.resolved || p.url, p.title, p.category)
      }
    }
    const dead = preset.filter(p => p.dead)
    if (dead.length) {
      droppedInvalid = dead.length
      log('      buang link tidak valid:', dead.length, dead.map(p => p.type).join(' '))
      for (let i = preset.length - 1; i >= 0; i--) if (preset[i].dead) preset.splice(i, 1)
    }
  }

  if (preset.length) {
    const isDefaultTitle = t => /^proyek baru\s*\d+$/i.test(String(t || '').trim())
    for (const p of preset) {
      if (!isDefaultTitle(p.title)) continue
      const pair = preset.find(
        q => q !== p && q.detail && q.detail === p.detail && q.title && !isDefaultTitle(q.title)
      )
      if (pair) p.title = pair.title
    }

    const pairCount = {}
    for (const p of preset) if (p.detail) pairCount[p.detail] = (pairCount[p.detail] || 0) + 1
    const trust = p => {
      if (p.source === 'saluran WA' || p.source === 'saluran') return 95
      if (p.kind === 'description') return 100
      if (p.byAuthor) return 90
      if (p.kind === 'bio') return 85
      if (p.kind === 'bioLink') return 80
      if (p.pinned) return 70
      if (p.kind === 'comment') return 20 + Math.min(p.digg, 50) / 5
      return 15
    }
    const typeRank = { '5mb': 0, 'xml': 1, 'sound': 2, 'font': 3, 'bahan': 4 }
    for (const p of preset)
      p.score =
        trust(p) +
        (pairCount[p.detail] > 1 ? 5 : 0) +
        (p.verified ? 15 : 0) +
        (ctx.level === 'core' ? 20 : ctx.level === 'support' ? 8 : 0)
    preset.sort(
      (a, b) =>
        (typeRank[a.type] ?? 5) - (typeRank[b.type] ?? 5) ||
        b.score - a.score ||
        b.digg - a.digg
    )
    log('      ranking:', preset.map(p => `${p.type}=${p.score}`).join(' '))
  }

  return { preset, others, openedTrees, droppedInvalid, channelInfo }
}
async function attachOtherSources(out, others, excludeUrl = null) {
  const shareUrls = shareLinksOf(others)
  if (shareUrls.length) {
    const labeled = await mapLimit(shareUrls, 4, async u => {
      const kind = shareKind(u)
      if (kind === 'chat') return null
      if (kind === 'telegram') {
        const username = (String(u).match(/\/([A-Za-z0-9_]{4,})\/?(?:[?#].*)?$/i) || [])[1] || ''
        return { url: u, kind, username }
      }
      let title = ''
      let avatar = null

      // Saluran WhatsApp: ambil nama & avatar resmi via internal bridge Baileys
      if (kind === 'channel') {
        const m = String(u).match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]{10,})/i)
        if (m) {
          const code = m[1]
          try {
            const res = await fetch(`http://127.0.0.1:4040/channel?code=${encodeURIComponent(code)}&previewOnly=1`, {
              signal: AbortSignal.timeout(4000)
            })
            const json = await res.json()
            if (json.ok) {
              title = noEmoji(json.channelName || '')
              avatar = json.channelAvatar || null
            } else {
              log('      saluran WA tidak valid/dihapus:', u, json.error)
              return null
            }
          } catch {}
        }
      }

      if (!title) {
        const body = await waPreview(u)
        if (body) {
          const og = ogTitle(body)
          if (!og || /^error\b|^page not found/i.test(og.trim())) {
            log('      saluran WA halaman error/not found:', u)
            return null
          }
          title = noEmoji(og.replace(/\s*[-–|]\s*WhatsApp (channel|group)$/i, ''))
          avatar = ogImage(body)
        }
      }

      if (!title) {
        log('      preview saluran gagal:', u)
        return null
      }

      return { url: u, kind, title: title || undefined, avatar: avatar || undefined }
    })
    const filtered = labeled.filter(Boolean)
    const order = { telegram: 0, channel: 1, group: 2 }
    filtered.sort((a, b) => (order[a.kind] ?? 9) - (order[b.kind] ?? 9))
    if (filtered.length) {
      out.shareLinks = filtered
      log(
        '      sumber lain:',
        filtered.map(x => `${x.kind}:${x.title || x.username || x.url}`).join(' | ')
      )
    }
  }
  if (others.length) {
    out.otherLinks = others
      .filter(o => o.url !== excludeUrl)
      .slice(0, 10)
      .map(o => (o.detail ? o : { url: o.url, source: o.source }))
  }
}
function mapPresetLinks(preset) {
  return preset.map(p => {
    const o = { type: p.type, url: p.resolved }
    if (p.title) o.title = p.title
    if (p.size) o.size = p.size
    if (p.ratio) o.ratio = p.ratio
    if (p.thumb) o.thumb = p.thumb
    if (p.thumbs && p.thumbs.length > 1) o.thumbs = p.thumbs
    if (p.source) o.source = p.source
    if (p.detail) o.detail = p.detail
    if (p.byAuthor) o.byAuthor = true
    if (p.pinned) o.pinned = true
    if (p.verified) o.verified = true
    return o
  })
}




/**
 * Jalur YouTube — ambil link dari deskripsi + komentar + balasan, lalu
 * pakai pipeline resolusi/klasifikasi yang sama dengan TikTok.
 */
async function runYoutube(input, flags, emit, cache) {
  const id = ytId(input)
  if (!id) throw new Error('link YouTube tidak valid')

  const cacheKey =
    'video:' + CACHE_VER + ':yt:' + id + (flags.has('--all') ? ':all' : '')
  const cached = cache && cache[cacheKey]
  if (cached) {
    const age = Math.round((Date.now() - cached.t) / 1000)
    log(`[cache] hit yt ${id} (${age}s lalu), lewati scraping`)
    emit(cached.v)
    return
  }

  log('[1/4] ambil data video YouTube...')
  const yt = await collectYoutube(id, { isAm: isAmUrl, pages: 5 })
  const videoUrl = `https://www.youtube.com/watch?v=${id}`
  log('      judul  =', yt.title)
  log('      channel=', yt.channel)
  log('      komentar =', yt.commentsScanned, '| balasan =', yt.repliesScanned)

  const collected = []
  const seenUrl = new Set()
  const add = (url, kind, extra) => {
    const u = cleanUrl(url)
    if (!u || seenUrl.has(u)) return
    if (isNoiseUrl(u)) return
    seenUrl.add(u)
    collected.push({
      url: u,
      source: sourceLabel(kind, extra),
      detail: extra?.detail || null,
      kind,
      pinned: !!extra?.pinned,
      byAuthor: !!extra?.byAuthor,
      digg: extra?.digg || 0
    })
  }
  for (const l of yt.links) add(l.url, l.kind, l)

  const ctx = videoContext(yt.title, yt.description, yt.channel, yt.links?.map(l => l.text || l.detail))
  log(
    '[2/4] konteks video:',
    ctx.level,
    ctx.matched.join(' ') || '(tanpa kata kunci preset)'
  )

  log('[3/4] telusuri & resolve link...')
  const { preset, others, openedTrees, droppedInvalid, channelInfo } = await resolveAndClassify(
    collected,
    add,
    flags,
    ctx,
    null,
    seenUrl,
    { title: yt.title, description: yt.description }
  )

  log('[4/4] selesai')
  const out = {
    ok: true,
    found: preset.length > 0,
    author: yt.channel || null,
    videoUrl
  }
  if (channelInfo) out.channelInfo = channelInfo
  out.presetLinks = mapPresetLinks(preset)
  if (ctx.level === 'none' && (others.length > 0 || droppedInvalid > 0)) {
    ctx.level = 'support'
  }
  if (ctx.level !== 'none') out.context = { level: ctx.level, matched: ctx.matched }

  if (!preset.length) {
    const checkedBits = []
    if (yt.description) checkedBits.push('deskripsi')
    checkedBits.push(`${yt.commentsScanned} komentar`)
    if (yt.repliesScanned) checkedBits.push(`${yt.repliesScanned} balasan`)
    out.message = `Link preset (5mb/xml) tidak ditemukan, sudah cek ${checkedBits.join(', ')}.`
    const market = marketLinksOf(collected)
    if (market.length) {
      out.message += ` Kemungkinan preset berbayar lewat marketplace: ${market[0]}`
      out.paidLinks = market.slice(0, 3)
    }
    out.checked = {
      description: !!yt.description,
      bio: false,
      bioLinkPage: false,
      linkInBio: openedTrees,
      comments: yt.commentsScanned,
      commentsDisabled: false,
      replies: yt.repliesScanned,
      context: ctx.level,
      invalidLinks: droppedInvalid
    }
    await attachOtherSources(out, others, null)
  }

  if (flags.has('--all')) {
    out.input = input
    out.videoId = id
    // Jika preset ditemukan, sertakan data video & channel
    if (out.found) {
      out.video = {
        id,
        url: videoUrl,
        title: yt.title || '',
        description: yt.description || '',
        createTime: yt.published ? Math.floor(Date.parse(yt.published) / 1000) : null,
        stats: {
          views: yt.views ?? null,
          likes: yt.likes ?? null,
          comments: yt.commentsScanned,
          shares: null
        },
        cover: yt.cover || null,
        playUrl: `/api/video/${id}`,
        playUrlNoWm: `/api/video/${id}`,
        width: 1280,
        height: 720,
        music: {
          id,
          title: yt.title || 'Sound YouTube',
          author: yt.channel || '',
          cover: yt.cover || null,
          original: true
        }
      }
      out.authorDetail = {
        uniqueId: null,
        nickname: yt.channel || '',
        bio: '',
        bioLink: null,
        avatar: yt.avatar || null
      }
    }
    out.otherLinks = others.slice(0, 30)
    out.scanned = {
      description: !!yt.description,
      bio: false,
      bioLinkPage: false,
      comments: yt.commentsScanned,
      replies: yt.repliesScanned,
      pinnedComment: null
    }
  }

  const final = stripNulls(out)
  if (cache) {
    cache[cacheKey] = { t: Date.now(), ttl: final.found ? TTL_FOUND : TTL_EMPTY, v: final }
    saveCache(cache)
  }
  emit(final)
}

function extractCleanInput(raw) {
  if (!raw || typeof raw !== 'string') return null
  const s = raw.trim()
  if (!s) return null
  if (/^\d{15,20}$/.test(s) || /^[\w-]{11}$/.test(s)) return s
  const m =
    s.match(/https?:\/\/(?:(?:vt|vm|www|m|t)\.)?(?:tiktok\.com|tt\.site)\/[^\s<>"'`]+/i) ||
    s.match(/https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be|youtube-nocookie\.com)\/[^\s<>"'`]+/i)
  if (m) {
    let u = m[0]
    while (/[.,;:!?'")\]}>]$/.test(u)) u = u.slice(0, -1)
    return u
  }
  const m2 = s.match(/(?:^|\s)((?:(?:vt|vm|www|m|t)\.)?(?:tiktok\.com|tt\.site)\/[^\s<>"'`]+|(?:(?:www|m|music)\.)?(?:youtube\.com|youtu\.be)\/[^\s<>"'`]+)/i)
  if (m2) {
    let u = m2[1]
    while (/[.,;:!?'")\]}>]$/.test(u)) u = u.slice(0, -1)
    return 'https://' + u
  }
  return s
}

async function main() {
  const args = process.argv.slice(2).filter(a => !a.startsWith('--'))
  const flags = new Set(process.argv.slice(2).filter(a => a.startsWith('--')))
  const rawInput = args[0]
  const input = rawInput ? extractCleanInput(rawInput) : null

  if (flags.has('--cache-clear')) {
    try {
      rmSync(CACHE_FILE, { force: true })
      log('[cache] dibersihkan')
    } catch {}
    if (!input) {
      process.stdout.write(JSON.stringify({ ok: true, message: 'cache dibersihkan' }, null, 2) + '\n')
      return
    }
  }

  const noCache = flags.has('--no-cache')
  const cache = noCache ? null : loadCache()
  const emit = out =>
    process.stdout.write(JSON.stringify(out, null, flags.has('--raw') ? 0 : 2) + '\n')

  if (!input) {
    emit({
      ok: false,
      error:
        'usage: node amfinder.js <url-tiktok-atau-youtube>  |  node amfinder.js <url-preset-untuk-resolve>\n' +
        'flags: --raw  --all  --no-cache  --cache-clear'
    })
    process.exit(1)
  }

  if (isYoutubeInput(input)) {
    await runYoutube(input, flags, emit, cache)
    return
  }

  if (/^https?:\/\//i.test(input) && !/(?:tiktok\.(?:com|v)|tt\.site)/i.test(input)) {
    const key = 'resolve:' + CACHE_VER + ':' + input
    const hit = cache && cache[key]
    if (hit) {
      log('[cache] resolve hit')
      emit(hit.v)
      return
    }
    log('[resolve] follow redirect...')
    const r = await resolveChain(input)
    const share = r.amUrl ? await getShareInfo(r.amUrl) : { title: null, thumb: null }
    const out = {
      ok: true,
      mode: 'resolve',
      input,
      resolved: r.amUrl || r.finalUrl,
      isAlight: !!r.amUrl,
      title: share.title,
      chain: r.chain
    }
    if (share.thumb) out.thumb = share.thumb
    if (share.thumbs && share.thumbs.length > 1) out.thumbs = share.thumbs
    if (typeof share.valid === 'boolean') out.valid = share.valid
    const rOut = stripNulls(out)
    if (cache) {
      cache[key] = { t: Date.now(), ttl: TTL_FOUND, v: rOut }
      saveCache(cache)
    }
    emit(rOut)
    return
  }

function isTikTokUrlExpired(url) {
  if (!url || typeof url !== 'string') return true
  if (url.startsWith('/')) return false
  const qm = url.match(/[?&](?:x-expires|expire)=(\d+)/i)
  if (qm) {
    const sec = Number(qm[1])
    if (!Number.isNaN(sec) && sec > 0) {
      return sec * 1000 <= Date.now() + 60_000
    }
  }
  const pm = url.match(/\/([a-f0-9]{32})\/([a-f0-9]{8})\//i)
  if (pm) {
    const expiresSec = parseInt(pm[2], 16)
    if (!Number.isNaN(expiresSec) && expiresSec > 1_000_000_000) {
      return expiresSec * 1000 <= Date.now() + 60_000
    }
  }
  return false
}

  log('[1/5] resolve url...')
  const { videoId, canonical } = await resolveTiktokUrl(input)
  log('      videoId =', videoId)

  // Sertakan CACHE_VER supaya hasil cache dari versi scraper lama (mis. saat
  // embed diblokir WAF dan deskripsi kosong) tidak ikut dipakai lagi.
  const cacheKey = 'video:' + CACHE_VER + ':' + videoId + (flags.has('--all') ? ':all' : '')
  const cached = cache && cache[cacheKey]
  if (cached) {
    const age = Math.round((Date.now() - cached.t) / 1000)
    log(`[cache] hit ${videoId} (${age}s lalu), lewati scraping`)
    const hit = cached.v
    if (flags.has('--all') && hit && hit.found === false) {
      delete hit.video
      delete hit.authorDetail
    }
    if (hit && hit.video && videoId) {
      const play = hit.video.playUrlNoWm || hit.video.playUrl
      if (isTikTokUrlExpired(play)) {
        hit.video.playUrl = '/api/video/' + videoId
        hit.video.playUrlNoWm = '/api/video/' + videoId
      }
    }
    emit(hit)
    return
  }

  log('[2/5] ambil data video...')
  let info = await getVideoInfo(videoId)
  // Embed sering diblokir WAF (503) sehingga deskripsi/author kosong dan
  // deteksi konteks jatuh ke "none". Isi dari tikwm sebelum lanjut.
  let tikwmPlay = null
  if (info.error || !info.description || !info.author?.uniqueId) {
    log('      tikwm: fallback info video...')
    const tw = await getVideoInfoTikwm(videoId)
    if (tw) {
      if (!info.description && tw.description) info.description = tw.description
      if (!info.author) info.author = {}
      if (!info.author.uniqueId && tw.author?.uniqueId) info.author.uniqueId = tw.author.uniqueId
      if (!info.author.nickname && tw.author?.nickname) info.author.nickname = tw.author.nickname
      // Statistik, cover, dan avatar ikut diisi. Tanpa ini, waktu embed diblokir
      // WAF, bagian video-meta di halaman hasil cuma menyisakan "Account" dan
      // "Comments" — Views/Likes hilang dan foto profil kosong.
      if (info.playCount == null) info.playCount = tw.playCount
      if (info.diggCount == null) info.diggCount = tw.diggCount
      if (info.commentCount == null) info.commentCount = tw.commentCount
      if (info.shareCount == null) info.shareCount = tw.shareCount
      if (!info.cover && tw.cover) info.cover = tw.cover
      if (!info.avatar && tw.avatar) info.avatar = tw.avatar
      if (!info.createTime && tw.createTime) info.createTime = tw.createTime
      if (!info.music && tw.music) info.music = tw.music
      if (tw.playUrl) tikwmPlay = tw.playUrl
      if (info.error) delete info.error
      log(
        '      tikwm: ok —',
        (info.author.uniqueId ? '@' + info.author.uniqueId : 'tanpa author') +
          (info.description ? ` | deskripsi ${info.description.length} char` : ' | tanpa deskripsi') +
          (info.playCount != null ? ` | ${info.playCount} play` : '')
      )
    }
  }
  const uniqueId =
    info.author?.uniqueId || canonical?.match(/tiktok\.com\/@([^/?#]+)/)?.[1] || ''
  if (uniqueId && !info.author?.uniqueId) info.author = { ...(info.author || {}), uniqueId }
  if (uniqueId) log('      author = @' + uniqueId)
  if (info.description) info.description = decodeEntities(info.description)

  let cleanPlay = null

  log('[3/5 & 4/5] ambil profil, bio link & komentar paralel...')
  const [profile, commentRes] = await Promise.all([
    getProfile(uniqueId),
    getComments(videoId, uniqueId)
  ])
  if (profile.bioLink) log('      bioLink =', profile.bioLink)
  const ctx = videoContext(info.description, info.author?.bio, profile.bio, info.author?.nickname, info.music?.title)
  log('      konteks video:', ctx.level, ctx.matched.join(' ') || '(tanpa kata kunci preset)')
  const topLevel = commentRes.items
  const commentsDisabled = commentRes.disabled === true
  log('      komentar =', topLevel.length, commentsDisabled ? '(dinonaktifkan)' : '')
  let replies = []
  const comments = topLevel

  const collected = []
  const seenUrl = new Set()
  const add = (url, kind, extra) => {
    const u = cleanUrl(url)
    if (!u || seenUrl.has(u)) return
    if (isNoiseUrl(u)) return
    seenUrl.add(u)
    collected.push({
      url: u,
      source: sourceLabel(kind, extra),
      detail: extra?.detail || null,
      kind,
      pinned: !!extra?.pinned,
      byAuthor: !!extra?.byAuthor,
      digg: extra?.digg || 0
    })
  }

  extractLinks(info.description || '').forEach(u => add(u, 'description'))
  extractLinks(profile.bio || '').forEach(u => add(u, 'bio'))
  ;(profile.bioLink ? [profile.bioLink] : []).forEach(u => add(u, 'bioLink'))
  ;(profile.links || []).forEach(u => add(u, 'bioLink'))
  for (const c of comments) {
    const detail = '@' + c.user + (c.reply ? ' (balasan)' : '')
    extractLinks(c.text).forEach(u =>
      add(u, 'comment', { pinned: c.pinned, byAuthor: c.byAuthor, digg: c.diggCount, detail })
    )
  }

  if (!collected.some(x => isAmUrl(x.url))) {
    const parents = getReplyParents(topLevel, 12)
    if (parents.length) log('      cek balasan komentar:', parents.length, 'thread...')
    const startLen = collected.length
    for (let i = 0; i < parents.length; i += 3) {
      const chunk = await mapLimit(parents.slice(i, i + 3), 3, p => getReplies(videoId, p.cid))
      for (const c of chunk.flat()) {
        replies.push(c)
        extractLinks(c.text).forEach(u =>
          add(u, 'comment', {
            pinned: false,
            byAuthor: !!uniqueId && c.user === uniqueId,
            digg: c.diggCount,
            detail: '@' + c.user + ' (balasan)'
          })
        )
      }
      await sleep(200)
      const found = collected.slice(startLen)
      if (found.some(x => isAmUrl(x.url))) break
      if (found.some(x => isFileUrl(x.url)) && i >= 6) break
      if (replies.length > 80) break
    }
    if (replies.length) log('      balasan  =', replies.length)
  }

  log('[5/5] telusuri & resolve link...')
  const { preset, others, openedTrees, droppedInvalid, channelInfo } = await resolveAndClassify(
    collected, add, flags, ctx,
    () => {
      if (flags.has('--all')) {
        cleanPlay = tikwmPlay
          ? Promise.resolve(tikwmPlay)
          : getCleanPlayUrl(canonical || `https://www.tiktok.com/@${uniqueId}/video/${videoId}`)
      }
    },
    seenUrl,
    {
      videoId,
      input,
      author: `@${uniqueId}`,
      uniqueId,
      nickname: info?.author?.nickname,
      description: info?.description,
      music: info?.music
    }
  )

  const videoUrl = canonical || `https://www.tiktok.com/@${uniqueId}/video/${videoId}`

  const out = {
    ok: true,
    found: preset.length > 0,
    author: uniqueId ? `@${uniqueId}` : null,
    videoUrl,
  }
  if (channelInfo) out.channelInfo = channelInfo
  out.presetLinks = mapPresetLinks(preset)
  if (ctx.level === 'none') {
    const commentCtx = videoContext(
      topLevel.map(c => c.text),
      replies.map(c => c.text)
    )
    if (commentCtx.level !== 'none') {
      ctx.level = commentCtx.level
      ctx.matched = commentCtx.matched
    } else if (others.length > 0 || droppedInvalid > 0) {
      ctx.level = 'support'
    }
  }
  if (ctx.level !== 'none') out.context = { level: ctx.level, matched: ctx.matched }

  if (!preset.length) {
    // Sebut hanya sumber yang benar-benar terbaca, supaya pesan tidak mengklaim
    // "sudah cek deskripsi" padahal deskripsi gagal diambil (mis. embed diblokir).
    const checkedBits = []
    if (info.description) checkedBits.push('deskripsi')
    if (info.author?.bio || profile.bio) checkedBits.push('bio')
    if (profile.bioLink) checkedBits.push('link-in-bio')
    checkedBits.push(
      commentsDisabled ? 'komentar (dinonaktifkan)' : `${topLevel.length} komentar`
    )
    if (replies.length) checkedBits.push(`${replies.length} balasan`)
    out.message = `Link preset (5mb/xml) tidak ditemukan, sudah cek ${checkedBits.join(', ')}.`
    const market = marketLinksOf(collected)
    if (market.length) {
      out.message += ` Kemungkinan preset berbayar lewat marketplace: ${market[0]}`
      out.paidLinks = market.slice(0, 3)
    }
    out.checked = {
      description: !!info.description,
      bio: !!(info.author?.bio || profile.bio),
      bioLinkPage: !!profile.bioLink,
      linkInBio: openedTrees,
      comments: topLevel.length,
      commentsDisabled,
      replies: replies.length,
      context: ctx.level,
      invalidLinks: droppedInvalid
    }
  await attachOtherSources(out, others, profile.bioLink)
  }

  if (flags.has('--all')) {
    out.input = input
    out.videoId = videoId
    // Jika preset ditemukan, sertakan data video & channel
    if (out.found && info) {
      out.video = {
        id: videoId,
        url: videoUrl,
        description: info.description || '',
        createTime: info.createTime || null,
        stats: {
          views: info.playCount ?? null,
          likes: info.diggCount ?? null,
          comments: info.commentCount ?? comments.length,
          shares: info.shareCount ?? null
        },
        cover: info.cover || null,
        // Embed TikTok sering kena WAF (503) sehingga info.playUrl kosong. Pakai
        // play dari tikwm (tanpa watermark) sebagai cadangan supaya pratinjau di
        // halaman hasil tetap berupa video, bukan cuma thumbnail.
        playUrl: info.playUrl || tikwmPlay || null,
        playUrlNoWm: cleanPlay ? await cleanPlay : tikwmPlay || null,
        width: info.width || null,
        height: info.height || null,
        music: info.music || null
      }
      out.authorDetail = {
        uniqueId,
        nickname: info.author?.nickname || profile.nickname || '',
        bio: info.author?.bio || profile.bio || '',
        bioLink: profile.bioLink || null,
        avatar: info.avatar || null
      }
    }
    out.otherLinks = others.slice(0, 30)
    out.scanned = {
      description: !!info.description,
      bio: !!(info.author?.bio || profile.bio),
      bioLinkPage: !!profile.bioLink,
      comments: topLevel.length,
      replies: replies.length,
      pinnedComment: comments.find(c => c.pinned)?.text || null
    }
  }

  const final = stripNulls(out)

  if (cache) {
    cache[cacheKey] = { t: Date.now(), ttl: final.found ? TTL_FOUND : TTL_EMPTY, v: final }
    saveCache(cache)
  }
  emit(final)
}

main().catch(err => {
  process.stdout.write(JSON.stringify({ ok: false, error: err.message }, null, 2) + '\n')
  process.exit(1)
})
