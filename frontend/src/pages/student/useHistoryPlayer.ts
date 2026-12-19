import { useCallback, useEffect, useRef, useState } from 'react'
import { artwork, defaultHistoryArtwork, historyAudioUrl, lessons, progress, read, write } from '../../data/history'
import type { HistoryLesson, Track } from '../../data/history'
import { getInitialLocalState, subscribeToSharedState, type DailyMissionRecord } from '../../dbService'
import { getTodayStr } from '../../lib/dailyMissionHelpers'
import { resolveEpisodeStepStatus, splitLessonPractice, type HistoryQuizOutcome } from '../../lib/historyQuizEngine'
import { syncHistoryStepToCloud } from '../../lib/historyQuizSync'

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

export interface TodayEpisodeStepStatus {
  zh: boolean
  el: boolean
  quizPassed: boolean
  quizTotal?: number
  quizFirstTryCorrect?: number
  quizSkipped?: number
  completedPreviously?: boolean
}

function readEpisodeStepStatus(
  missions: Record<string, DailyMissionRecord> | undefined,
  lessonId: string
): TodayEpisodeStepStatus {
  return resolveEpisodeStepStatus(missions, lessonId, getTodayStr())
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
  const [autoOpenQuizToken, setAutoOpenQuizToken] = useState(0)
  const [dailyMissions, setDailyMissions] = useState<Record<string, DailyMissionRecord>>(
    () => getInitialLocalState().daily_missions || {}
  )
  const dailyMissionsRef = useRef(dailyMissions)
  const [todayStepStatus, setTodayStepStatus] = useState<TodayEpisodeStepStatus>(() =>
    readEpisodeStepStatus(getInitialLocalState().daily_missions, selection.lesson.id)
  )

  // 订阅云端共享状态，确保直接打开 /history 时能拉到最新云端打卡与跨设备进度
  useEffect(() => {
    const unsub = subscribeToSharedState(state => {
      const missions = state.daily_missions || {}
      dailyMissionsRef.current = missions
      setDailyMissions(missions)
      setTodayStepStatus(readEpisodeStepStatus(missions, active.current.lesson.id))
    })
    return () => {
      if (typeof unsub === 'function') unsub()
    }
  }, [])

  const resume = useRef<number | null>(null)
  const maxHeardRef = useRef(0)
  const lastTimeRef = useRef(0)
  /** 记录上次有效推进时的真实墙钟时间，确保手机 Chrome 锁屏/切后台节流 timeupdate 时仍能精确核算 1.0× 连续收听 */
  const lastWallMsRef = useRef(0)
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
    lastWallMsRef.current = 0
    setMaxHeard(initMax)
    setTodayStepStatus(readEpisodeStepStatus(dailyMissionsRef.current, next.id))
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
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && el && !el.paused && resume.current === null && lastWallMsRef.current > 0) {
        const nowMs = Date.now()
        const cur = el.currentTime
        const delta = cur - lastTimeRef.current
        const wallElapsedSec = Math.max(0, (nowMs - lastWallMsRef.current) / 1000)
        if (delta >= 0 && delta <= Math.max(2.5, wallElapsedSec + 3.0)) {
          if (cur > maxHeardRef.current) {
            maxHeardRef.current = cur
            setMaxHeard(cur)
          }
          lastTimeRef.current = cur
          lastWallMsRef.current = nowMs
          setPosition(cur)
        }
      }
      persist()
    }
    window.addEventListener('pagehide', persist)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      persist()
      stopWord()
      el.pause()
      window.removeEventListener('pagehide', persist)
      document.removeEventListener('visibilitychange', onVisibility)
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
    lastWallMsRef.current = el.paused ? 0 : Date.now()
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

  const markQuizPassed = useCallback((outcome: HistoryQuizOutcome) => {
    const curLesson = active.current.lesson
    const synced = syncHistoryStepToCloud(curLesson, { kind: 'quiz', outcome })
    setTodayStepStatus(synced.entry)
    setDailyMissions(getInitialLocalState().daily_missions || {})
    if (synced.allThreeDone) {
      setStatusToast(
        `🎉 本集《${curLesson.titleZh}》双语 100% 听读 + 官方练习册小测全部通关！今日历史故事任务已自动点亮${synced.syncedWords > 0 ? `，并同步了 ${synced.syncedWords} 个历史词汇` : ''}！`
      )
    } else {
      const missing: string[] = []
      if (!synced.entry.zh) missing.push('中文故事版')
      if (!synced.entry.el) missing.push('希腊语磨耳朵版')
      setStatusToast(
        `✅ 本集练习册小测已过关（首答对 ${outcome.firstTryCorrect}/${outcome.total} 题）！把「${missing.join(' + ')}」以 1.0× 原速听完 100% 即可点亮今日历史故事任务。`
      )
    }
  }, [])

  const onEnded = () => {
    const el = audio.current
    if (!el?.ended) return
    const nowMs = Date.now()
    const dur = Number.isFinite(el.duration) ? el.duration : duration
    // 兼容手机 Chrome 锁屏/切后台播完音频（期间 timeupdate 被系统节流未触发）：按真实墙钟流逝时间核算 1.0× 连续收听
    if (dur > 0 && lastWallMsRef.current > 0 && maxHeardRef.current < dur - 2.5) {
      const wallElapsedSec = Math.max(0, (nowMs - lastWallMsRef.current) / 1000)
      const remainingToEnd = Math.max(0, dur - lastTimeRef.current)
      if (wallElapsedSec + 3.0 >= remainingToEnd) {
        maxHeardRef.current = dur
        setMaxHeard(dur)
      }
    }
    // 确认已完整连续播完 100%（末尾留 2.5 秒静音容差）
    const trulyComplete = dur > 0 && maxHeardRef.current >= Math.max(5, dur - 2.5)
    lastWallMsRef.current = 0
    finished.current = true
    setPlaying(false)
    let audioBothDone = false
    let allThreeDone = false
    if (trulyComplete) {
      write(lesson.id + '_' + track, { position: 0, finished: true })
      const synced = syncHistoryStepToCloud(lesson, { kind: 'audio', track, heardSec: dur })
      audioBothDone = synced.audioBothDone
      allThreeDone = synced.allThreeDone
      setTodayStepStatus(synced.entry)
      setDailyMissions(getInitialLocalState().daily_missions || {})

      if (synced.allThreeDone) {
        setStatusToast(
          `🎉 本集《${lesson.titleZh}》双语 100% 听读 + 官方练习册小测全部通关！今日历史故事任务已自动点亮${synced.syncedWords > 0 ? `，并同步了 ${synced.syncedWords} 个历史词汇` : ''}！`
        )
      } else if (synced.audioBothDone) {
        const qCount = splitLessonPractice(lesson.practice).objective.length
        setAutoOpenQuizToken(n => n + 1)
        setStatusToast(
          `✅ 中希双语均已 100% 听完！下方「本集练习册小测」已自动展开，做完这 ${qCount} 道官方练习册题即可点亮今日历史故事任务！`
        )
      } else {
        setStatusToast(
          track === 'zh'
            ? `✅ 中文故事版已完整听完！请切换「希腊语磨耳朵版」听完 100%，再做完下方练习册小测即可点亮今日任务。`
            : `✅ 希腊语磨耳朵版已完整听完！请切换「中文故事版」听完 100%，再做完下方练习册小测即可点亮今日任务。`
        )
      }
    } else {
      setStatusToast('请从头完整播放完本集音频，系统会自动点亮完成标记。')
    }
    if (checkTimer() || timer === 'episode') { changeTimer('off'); return }
    if (mode === 'loop') play()
    else if (mode === 'next' && trulyComplete) {
      // 仅在另一轨还未听完时自动切换另一轨；两轨都听完但还没做题时停在本集让孩子做小测，不跳走打断
      if (!audioBothDone) {
        if (track === 'zh') select(lesson, 'el', true)
        else select(lesson, 'zh', true)
      } else if (allThreeDone) {
        move(1, true)
      }
    }
  }
  return {
    audio, lesson, track, playing, position, duration, maxHeard,
    todayStepStatus, todayTrackDone: { zh: todayStepStatus.zh, el: todayStepStatus.el },
    dailyMissions, autoOpenQuizToken, statusToast, rate, mode, timer, remaining, error,
    select, move, seek, play, pause, changeTimer, onEnded, save, wordIndex, markQuizPassed,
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
      lastWallMsRef.current = el.paused ? 0 : Date.now()
      setPosition(el.currentTime)
    },
    onTimeUpdate() {
      if (resume.current !== null) return
      const el = audio.current!
      if (el.playbackRate !== 1) el.playbackRate = 1
      const nowMs = Date.now()
      const cur = el.currentTime
      // 仅记录真实 1.0× 连续播放推进到的最远位置：兼容手机锁屏/后台 timeupdate 节流，同时严禁向前快进跳过未听片段
      const delta = cur - lastTimeRef.current
      const wallElapsedSec = lastWallMsRef.current > 0 ? Math.max(0, (nowMs - lastWallMsRef.current) / 1000) : 0
      const maxAllowedDelta = Math.max(2.5, wallElapsedSec + 3.0)
      if (delta >= 0 && delta <= maxAllowedDelta) {
        if (cur > maxHeardRef.current) {
          maxHeardRef.current = cur
          setMaxHeard(cur)
        }
      } else if (cur > maxHeardRef.current + 1.5) {
        el.currentTime = maxHeardRef.current
        lastTimeRef.current = maxHeardRef.current
        lastWallMsRef.current = nowMs
        setPosition(maxHeardRef.current)
        return
      }
      lastTimeRef.current = cur
      lastWallMsRef.current = nowMs
      setPosition(cur)
      save()
      checkTimer()
      if (timer === 'episode' && Number.isFinite(el.duration)) el.volume = Math.min(1, Math.max(0, (el.duration - el.currentTime) / 3))
    },
    onPlay() {
      if (audio.current) {
        if (audio.current.playbackRate !== 1) audio.current.playbackRate = 1
        lastTimeRef.current = audio.current.currentTime
      }
      lastWallMsRef.current = Date.now()
      setPlaying(true)
      setError('')
    },
    onPause() {
      if (audio.current && lastWallMsRef.current > 0 && resume.current === null) {
        const nowMs = Date.now()
        const cur = audio.current.currentTime
        const delta = cur - lastTimeRef.current
        const wallElapsedSec = Math.max(0, (nowMs - lastWallMsRef.current) / 1000)
        if (delta >= 0 && delta <= Math.max(2.5, wallElapsedSec + 3.0) && cur > maxHeardRef.current) {
          maxHeardRef.current = cur
          setMaxHeard(cur)
        }
        lastTimeRef.current = cur
      }
      lastWallMsRef.current = 0
      setPlaying(word.current?.resumeStory ?? false)
      save(true)
    },
    onError() {
      stopWord()
      setPlaying(false)
      setError('这条音轨暂时无法载入，请检查网络后重试。')
    },
  }
}
