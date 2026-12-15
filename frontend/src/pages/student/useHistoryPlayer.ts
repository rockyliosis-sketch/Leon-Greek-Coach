import { useCallback, useEffect, useRef, useState } from 'react'
import { artwork, defaultHistoryArtwork, historyAudioUrl, lessons, progress, read, write } from '../../data/history'
import type { HistoryLesson, Track } from '../../data/history'
import { getInitialLocalState, saveSharedState } from '../../dbService'
import { getMondayDateStr, getTodayStr, getWeeklyNoteUnit, normalizeGreekKey } from '../../lib/dailyMissionHelpers'
import historyVocabIndexData from '../../data/history_vocab_index.json'

export const speeds = [1]
export type PlayMode = 'next' | 'loop' | 'stop'
function preferredSpeed(_track: Track) {
  return 1
}
function lastSelection() {
  try {
    const qLesson = new URLSearchParams(window.location.search).get('lesson')
    if (qLesson) {
      const hit = lessons.find(item => item.id === qLesson)
      if (hit) return { lesson: hit, track: 'zh' as const }
    }
  } catch { /* ignore */ }
  const last = read('last', { id: '', track: 'zh' })
  return { lesson: lessons.find(item => item.id === last.id) || lessons[0], track: last.track === 'el' ? 'el' as const : 'zh' as const }
}

function syncHistoryTrackToCloud(lesson: HistoryLesson, track: Track, heardSec: number): { bothDone: boolean; syncedWords: number } {
  const todayStr = getTodayStr()
  const state = getInitialLocalState()
  const existingMissions = state.daily_missions || {}
  const prevMission = existingMissions[todayStr] || {
    date: todayStr,
    hasTutorClass: false,
    lightPreviewMode: false,
    vocabChecks: { morning: false, afternoon: false, night: false },
    blocks: {},
  }
  const prevLog = prevMission.historyLog || {
    listened: false,
    episodesCount: 0,
    episodeNote: '',
    episodeIds: [],
  }
  const prevTrackMap = { ...(prevLog.trackCompletion || {}) }
  const curTrack = { ...(prevTrackMap[lesson.id] || {}) }
  if (track === 'zh') {
    curTrack.zh = true
    curTrack.zhHeardSec = Math.max(curTrack.zhHeardSec || 0, Math.round(heardSec))
  } else {
    curTrack.el = true
    curTrack.elHeardSec = Math.max(curTrack.elHeardSec || 0, Math.round(heardSec))
  }
  prevTrackMap[lesson.id] = curTrack

  const bothDone = Boolean(curTrack.zh && curTrack.el)
  const prevIds = Array.isArray(prevLog.episodeIds) ? prevLog.episodeIds : []
  const nextIds = bothDone && !prevIds.includes(lesson.id) ? [...prevIds, lesson.id] : prevIds
  const nextEps = nextIds
    .map(id => lessons.find(l => l.id === id))
    .filter(Boolean) as HistoryLesson[]
  const noteStr = nextEps.map(e => `${e.grade}年级U${e.unitNumber}L${e.lessonNumber}《${e.titleZh}》`).join('、')

  const nextMission = {
    ...prevMission,
    historyLog: {
      listened: nextIds.length > 0,
      episodesCount: nextIds.length,
      episodeNote: noteStr,
      episodeIds: nextIds,
      trackCompletion: prevTrackMap,
    },
  }

  const patch: Record<string, any> = {
    daily_missions: {
      ...existingMissions,
      [todayStr]: nextMission,
    },
  }

  let syncedWords = 0
  if (bothDone && !prevIds.includes(lesson.id)) {
    const vocabIdx = historyVocabIndexData as Record<string, Array<{ el: string; zh: string }>>
    const epWords = vocabIdx[lesson.id] || []
    if (epWords.length > 0) {
      const existingCustom = state.custom_vocab || []
      const seenNorm = new Set(existingCustom.map((w: any) => normalizeGreekKey(w?.word_greek || '')))
      let maxId = existingCustom.reduce((acc: number, w: any) => Math.max(acc, Number(w?.id) || 0), 90000)
      const toAdd: any[] = []
      const histUnitNum = getWeeklyNoteUnit(todayStr, 500)
      for (const ew of epWords) {
        const cleanEl = String(ew.el || '').replace(/^\([^)]*\)\s*/, '').trim()
        const cleanZh = String(ew.zh || '').replace(/[\u0370-\u03FF\u1F00-\u1FFF]/g, '').trim()
        const norm = normalizeGreekKey(cleanEl)
        if (!norm || !cleanZh || seenNorm.has(norm)) continue
        seenNorm.add(norm)
        maxId += 1
        toAdd.push({
          id: maxId,
          book_id: '历史故事词汇',
          unit: histUnitNum,
          word_greek: cleanEl,
          word_chinese: cleanZh,
          pronunciation: 'new',
          example_greek: '',
          example_chinese: '',
          note_date: todayStr,
          source: 'history_story',
          history_lesson_id: lesson.id,
        })
      }
      if (toAdd.length > 0) {
        syncedWords = toAdd.length
        patch.custom_vocab = [...existingCustom, ...toAdd]
        patch.unit_study_dates = {
          ...(state.unit_study_dates || {}),
          [`历史故事词汇_${histUnitNum}`]: getMondayDateStr(todayStr),
        }
      }
    }
  }

  saveSharedState(patch)
  return { bothDone, syncedWords }
}

export function useHistoryPlayer() {
  const audio = useRef<HTMLAudioElement>(null)
  const [selection, setSelection] = useState(lastSelection)
  const active = useRef(selection)
  const { lesson, track } = selection
  const [rate, setRate] = useState(() => preferredSpeed(track))
  const [mode, setMode] = useState<PlayMode>(() => read('mode', 'next'))
  const [timer, setTimer] = useState('off')
  const deadline = useRef(0)
  const [remaining, setRemaining] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [error, setError] = useState('')
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState(0)
  const [maxHeard, setMaxHeard] = useState(0)
  const [statusToast, setStatusToast] = useState('')
  const [todayTrackDone, setTodayTrackDone] = useState<{ zh: boolean; el: boolean }>(() => {
    const st = getInitialLocalState()
    const tc = st.daily_missions?.[getTodayStr()]?.historyLog?.trackCompletion?.[selection.lesson.id]
    return { zh: Boolean(tc?.zh), el: Boolean(tc?.el) }
  })
  const resume = useRef<number | null>(null)
  const maxHeardRef = useRef(0)
  const lastTimeRef = useRef(0)
  const lastSaved = useRef(-1)
  const finished = useRef(false)
  const word = useRef<{ clip: HTMLAudioElement; resumeStory: boolean } | null>(null)
  const [wordIndex, setWordIndex] = useState<number | null>(null)
  const stopWord = useCallback(() => {
    const current = word.current
    if (!current) return
    word.current = null
    current.clip.onended = null
    current.clip.onerror = null
    current.clip.pause()
    current.clip.removeAttribute('src')
    current.clip.load()
    setWordIndex(null)
  }, [])
  const save = useCallback((force = false) => {
    const el = audio.current
    if (!el || resume.current !== null || el.readyState < 1 || finished.current) return
    const seconds = Math.floor(el.currentTime)
    if (!force && Math.abs(seconds - lastSaved.current) < 3) return
    const current = active.current
    write(current.lesson.id + '_' + current.track, { position: el.currentTime, finished: false })
    lastSaved.current = seconds
  }, [])
  const play = useCallback(() => {
    stopWord()
    const el = audio.current
    if (!el) return
    if (finished.current) { el.currentTime = 0; finished.current = false }
    setError('')
    void el.play().catch((e: Error) => {
      if (e.name !== 'AbortError') setError('播放未能开始，请检查网络后再点播放。')
    })
  }, [stopWord])
  const pause = useCallback(() => {
    stopWord()
    audio.current?.pause()
    setPlaying(false)
  }, [stopWord])
  const select = useCallback((next: HistoryLesson, language: Track, autoplay: boolean) => {
    const el = audio.current
    if (!el) return
    stopWord()
    save(true)
    const previous = active.current
    if (previous.lesson !== next) {
      // WebKit can expose ended before dispatching its ended event.
      if (el.ended) write(previous.lesson.id + '_' + previous.track, { position: 0, finished: true })
      setTimer(value => value === 'episode' ? 'off' : value)
      if (!deadline.current) el.volume = 1
    }
    const saved = progress(next, language)
    resume.current = saved.finished ? 0 : saved.position
    active.current = { lesson: next, track: language }
    finished.current = saved.finished
    lastSaved.current = -1
    const initMax = saved.finished ? 0 : Math.max(0, Number(saved.position) || 0)
    maxHeardRef.current = initMax
    lastTimeRef.current = initMax
    setMaxHeard(initMax)
    const curCloud = getInitialLocalState().daily_missions?.[getTodayStr()]?.historyLog?.trackCompletion?.[next.id]
    setTodayTrackDone({ zh: Boolean(curCloud?.zh), el: Boolean(curCloud?.el) })
    setStatusToast('')
    setSelection(active.current)
    write('last', { id: next.id, track: language })
    write('track_' + next.id, language)
    setPosition(resume.current)
    setDuration(language === 'zh' ? next.durationZhSec : next.durationElSec)
    setRate(1)
    setError('')
    setPlaying(false)
    el.src = historyAudioUrl(language === 'zh' ? next.audioZh : next.audioEl)
    el.defaultPlaybackRate = 1
    el.playbackRate = 1
    el.load()
    // The play call stays in the gesture/ended handler, including when switching tracks.
    if (autoplay) { finished.current = false; play() }
  }, [play, save, stopWord])
  useEffect(() => {
    const el = audio.current!
    select(active.current.lesson, active.current.track, false)
    const persist = () => save(true)
    window.addEventListener('pagehide', persist)
    document.addEventListener('visibilitychange', persist)
    return () => {
      persist()
      stopWord()
      el.pause()
      window.removeEventListener('pagehide', persist)
      document.removeEventListener('visibilitychange', persist)
    }
  }, [select, save, stopWord])
  const seek = useCallback((value: number) => {
    const el = audio.current
    if (!el || !Number.isFinite(el.duration)) return
    // 严格禁止向前快进超过已听位置，仅允许往回拖动重听
    const capped = Math.min(Math.max(0, value), maxHeardRef.current, el.duration)
    finished.current = false
    el.currentTime = capped
    lastTimeRef.current = capped
    setPosition(capped)
    save(true)
  }, [save])
  const move = useCallback((step: number, autoplay: boolean) => {
    const current = active.current
    const next = lessons[lessons.indexOf(current.lesson) + step]
    if (next) select(next, current.track, autoplay)
  }, [select])
  const changeTimer = useCallback((value: string) => {
    const seconds = Number(value) * 60
    deadline.current = seconds > 0 ? Date.now() + seconds * 1000 : 0
    setRemaining(seconds > 0 ? seconds : 0)
    setTimer(value)
    if (audio.current) audio.current.volume = 1
    if (word.current) word.current.clip.volume = 1
  }, [])
  const checkTimer = useCallback(() => {
    if (!deadline.current || !audio.current) return false
    const seconds = (deadline.current - Date.now()) / 1000
    setRemaining(Math.max(0, Math.ceil(seconds)))
    if (seconds <= 0) {
      pause()
      changeTimer('off')
      return true
    }
    audio.current.volume = Math.min(1, seconds / 3)
    if (word.current) word.current.clip.volume = Math.min(1, seconds / 3)
    return false
  }, [changeTimer, pause])
  useEffect(() => {
    if (!deadline.current) return
    const interval = window.setInterval(checkTimer, 250)
    document.addEventListener('visibilitychange', checkTimer)
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', checkTimer) }
  }, [timer, checkTimer])
  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    const session = navigator.mediaSession
    const cover = artwork(lesson)
    const src = new URL(cover, window.location.origin).href
    if (typeof MediaMetadata !== 'undefined') session.metadata = new MediaMetadata({
      title: lesson.titleZh + ' · ' + (track === 'zh' ? '中文故事' : '希腊语故事'),
      artist: '希腊历史故事馆', album: lesson.unitTitleZh,
      artwork: cover === defaultHistoryArtwork
        ? [{ src, type: 'image/png' }]
        : [{ src, type: 'image/jpeg', sizes: '1600x900' }],
    })
    const actions: Partial<Record<MediaSessionAction, MediaSessionActionHandler>> = {
      play, pause,
      previoustrack: () => move(-1, true), nexttrack: () => move(1, true),
      seekbackward: e => seek((audio.current?.currentTime || 0) - (e.seekOffset || 15)),
      seekto: e => { if (e.seekTime !== undefined) seek(e.seekTime) },
    }
    const keys = Object.keys(actions) as MediaSessionAction[]
    for (const key of keys) {
      try { session.setActionHandler(key, actions[key]!) } catch { /* Supported actions vary by iPadOS version. */ }
    }
    return () => {
      for (const key of keys) { try { session.setActionHandler(key, null) } catch { /* Unsupported action. */ } }
      session.metadata = null
      session.playbackState = 'none'
    }
  }, [lesson, track, move, play, pause, seek])
  useEffect(() => {
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused'
  }, [playing, lesson, track])
  const onEnded = () => {
    const el = audio.current
    if (!el?.ended) return
    const dur = Number.isFinite(el.duration) ? el.duration : duration
    // 确认已完整连续播完 100%（末尾留 2.5 秒静音容差）
    const trulyComplete = dur > 0 && maxHeardRef.current >= Math.max(5, dur - 2.5)
    finished.current = true
    setPlaying(false)
    if (trulyComplete) {
      write(lesson.id + '_' + track, { position: 0, finished: true })
      const synced = syncHistoryTrackToCloud(lesson, track, dur)
      setTodayTrackDone(prev => ({
        zh: prev.zh || track === 'zh',
        el: prev.el || track === 'el',
      }))
      if (synced.bothDone) {
        setStatusToast(
          `🎉 本集《${lesson.titleZh}》中文版与希腊语版已双双 100% 听完！今日历史故事任务已自动点亮${synced.syncedWords > 0 ? `，并同步了 ${synced.syncedWords} 个历史词汇` : ''}！`
        )
      } else {
        setStatusToast(
          track === 'zh'
            ? `✅ 中文故事版已完整听完！请切换「希腊语磨耳朵版」完整听完一遍即可点亮今日历史故事徽章。`
            : `✅ 希腊语磨耳朵版已完整听完！请切换「中文故事版」完整听完一遍即可点亮今日历史故事徽章。`
        )
      }
    } else {
      setStatusToast('请从头完整播放完本集音频，系统会自动点亮完成标记。')
    }
    if (checkTimer() || timer === 'episode') { changeTimer('off'); return }
    if (mode === 'loop') play()
    else if (mode === 'next' && trulyComplete) {
      // 若另一轨今日还未听完，自动引导切换另一轨听读
      if (track === 'zh' && !todayTrackDone.el) {
        select(lesson, 'el', true)
      } else if (track === 'el' && !todayTrackDone.zh) {
        select(lesson, 'zh', true)
      } else {
        move(1, true)
      }
    }
  }
  return {
    audio, lesson, track, playing, position, duration, maxHeard, todayTrackDone, statusToast, rate, mode, timer, remaining, error,
    select, move, seek, play, pause, changeTimer, onEnded, save, wordIndex,
    playWord(index: number) {
      const el = audio.current!
      if (checkTimer()) return
      const resumeStory = word.current?.resumeStory ?? !el.paused
      stopWord()
      save(true)
      el.pause()
      const clip = new Audio()
      word.current = { clip, resumeStory }
      setWordIndex(index)
      setError('')
      const finish = (failed: boolean) => {
        if (word.current?.clip !== clip || checkTimer()) return
        stopWord()
        if (resumeStory) play()
        if (failed) setError('词卡发音暂时无法播放。')
      }
      clip.onended = () => finish(false)
      clip.onerror = () => finish(true)
      clip.volume = el.volume
      clip.src = historyAudioUrl(lesson.id + '/word-' + (index + 1) + '.mp3')
      void clip.play().catch(() => finish(true))
    },
    changeRate(_value: number) {
      if (audio.current) audio.current.playbackRate = 1
      setRate(1)
    },
    changeMode(value: PlayMode) { setMode(value); write('mode', value) },
    onMetadata() {
      const el = audio.current!
      if (Number.isFinite(el.duration)) setDuration(el.duration)
      if (resume.current !== null) {
        if (resume.current > 0 && resume.current < el.duration) el.currentTime = resume.current
        resume.current = null
      }
      el.defaultPlaybackRate = 1
      el.playbackRate = 1
      lastTimeRef.current = el.currentTime
      setPosition(el.currentTime)
    },
    onTimeUpdate() {
      if (resume.current !== null) return
      const el = audio.current!
      if (el.playbackRate !== 1) el.playbackRate = 1
      const cur = el.currentTime
      // 仅记录连续正常播放推进到的最远位置（禁止跳过未听片段）
      const delta = cur - lastTimeRef.current
      if (delta >= 0 && delta <= 2.2) {
        if (cur > maxHeardRef.current) {
          maxHeardRef.current = cur
          setMaxHeard(cur)
        }
      } else if (cur > maxHeardRef.current + 1.5) {
        el.currentTime = maxHeardRef.current
        lastTimeRef.current = maxHeardRef.current
        setPosition(maxHeardRef.current)
        return
      }
      lastTimeRef.current = cur
      setPosition(cur)
      save()
      checkTimer()
      if (timer === 'episode' && Number.isFinite(el.duration)) el.volume = Math.min(1, Math.max(0, (el.duration - el.currentTime) / 3))
    },
    onPlay() {
      if (audio.current && audio.current.playbackRate !== 1) audio.current.playbackRate = 1
      setPlaying(true)
      setError('')
    },
    onPause() { setPlaying(word.current?.resumeStory ?? false); save(true) },
    onError() {
      stopWord()
      setPlaying(false)
      setError('这条音轨暂时无法载入，请检查网络后重试。')
    },
  }
}
