import { useEffect, useMemo, useState } from 'react'
import type { HistoryLesson, PracticeQuestion } from '../../data/history'
import {
  formatHistoryQuizShortTag,
  maxAllowedSkips,
  splitLessonPractice,
  type HistoryQuizOutcome,
} from '../../lib/historyQuizEngine'
import { submitHistoryQuestionFeedback } from '../../lib/historyQuizSync'

function shuffled<T>(items: readonly T[]): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

interface QuestionAttemptResult {
  firstTryOk: boolean
  skipped: boolean
}

function ObjectiveQuestionCard({
  q,
  id,
  lessonTitleZh,
  isRetryRound,
  onFirstAttemptLocked,
  onComplete,
}: {
  q: PracticeQuestion
  id: string
  lessonTitleZh: string
  isRetryRound: boolean
  onFirstAttemptLocked?: (firstTryOk: boolean) => void
  onComplete: (res: QuestionAttemptResult) => void
}) {
  const [hint, setHint] = useState(false)
  const [selected, setSelected] = useState('')
  const [locked, setLocked] = useState(false)
  const [firstTryOk, setFirstTryOk] = useState<boolean | null>(null)
  const [feedback, setFeedback] = useState('')
  const [lockSeconds, setLockSeconds] = useState(0)
  const [report, setReport] = useState('')

  // 选项洗牌（仅在挂载时初始化一次）
  const [options] = useState(() => shuffled(q.options || []))
  const pairs = q.pairs || []
  const [rights] = useState(() => shuffled(pairs.map(p => p.right)))
  const [left, setLeft] = useState('')
  const [solved, setSolved] = useState<string[]>([])
  const [matchHadMistake, setMatchHadMistake] = useState(false)

  // 答错后的 4 秒精读倒计时锁（防止盲点跳过中文解析）
  useEffect(() => {
    if (lockSeconds <= 0) return
    const timer = window.setInterval(() => {
      setLockSeconds(prev => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [lockSeconds])

  function handleChoose(opt: string) {
    if (locked) return
    setSelected(opt)
    setLocked(true)
    const ok = opt === q.answer
    setFirstTryOk(ok)
    onFirstAttemptLocked?.(ok)
    if (ok) {
      setFeedback('答对了！')
    } else {
      setFeedback(`答错了，正确答案是：${q.answer}`)
      setLockSeconds(4)
    }
  }

  function handlePair(right: string) {
    if (!left || locked) return
    setSelected(`${left} → ${right}`)
    if (pairs.some(p => p.left === left && p.right === right)) {
      const nextSolved = [...solved, left]
      setSolved(nextSolved)
      setLeft('')
      if (nextSolved.length === pairs.length) {
        setLocked(true)
        const ok = !matchHadMistake
        setFirstTryOk(ok)
        onFirstAttemptLocked?.(ok)
        if (ok) {
          setFeedback('全部配对一次成功！')
        } else {
          setFeedback('配对完成，刚才有配错的地方，请精读解析再继续。')
          setLockSeconds(4)
        }
      } else {
        setFeedback('配对成功，继续下一组。')
      }
    } else {
      setMatchHadMistake(true)
      onFirstAttemptLocked?.(false)
      setFeedback('这组不太对，再仔细想一想哪两个有关联？')
    }
  }

  async function handleReport() {
    setReport('正在提交...')
    try {
      await submitHistoryQuestionFeedback({
        questionId: id,
        greek: q.questionEl,
        expected:
          q.answer ||
          pairs.map(p => `${p.left} → ${p.right}`).join('；') ||
          '官方练习册题',
        userTyped: selected,
        lessonTitleZh,
      })
      setReport('已提交给家长')
    } catch {
      setReport('提交失败，点此重试')
    }
  }

  return (
    <div className="hh-question">
      {isRetryRound && (
        <div className="hh-retry-pill">🔁 错题复考：答对即可清零过关</div>
      )}
      <h3 lang="el">{q.questionEl}</h3>
      <button type="button" aria-expanded={hint} onClick={() => setHint(!hint)}>
        {hint ? '收起中文提示' : '💡 看中文提示'}
      </button>
      {hint && <p className="hh-aside">{q.questionZhHint}</p>}

      {q.type === 'match' ? (
        <div className="hh-match">
          <div>
            {pairs.map(p => (
              <button
                type="button"
                key={p.left}
                disabled={locked || solved.includes(p.left)}
                aria-pressed={p.left === left}
                className={solved.includes(p.left) ? 'hh-opt-correct' : undefined}
                onClick={() => setLeft(p.left)}
              >
                {p.left}
                {solved.includes(p.left) ? ' ✓' : ''}
              </button>
            ))}
          </div>
          <div>
            {rights.map(right => {
              const matched = pairs.some(p => p.right === right && solved.includes(p.left))
              return (
                <button
                  type="button"
                  key={right}
                  disabled={locked || !left || matched}
                  className={matched ? 'hh-opt-correct' : undefined}
                  onClick={() => handlePair(right)}
                >
                  {right}
                  {matched ? ' ✓' : ''}
                </button>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="hh-options">
          {options.map(opt => {
            const isPicked = opt === selected
            const isAnswer = opt === q.answer
            let cls = ''
            if (locked) {
              if (isAnswer) cls = 'hh-opt-correct'
              else if (isPicked) cls = 'hh-opt-wrong'
            }
            return (
              <button
                type="button"
                key={opt}
                disabled={locked}
                aria-pressed={isPicked}
                className={cls || undefined}
                onClick={() => handleChoose(opt)}
              >
                {opt}
              </button>
            )
          })}
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={
            'hh-feedback' +
            (locked ? (firstTryOk ? ' hh-feedback-ok' : ' hh-feedback-wrong') : '')
          }
        >
          <strong>{feedback}</strong>
          {locked && q.explanationZh && <p>{q.explanationZh}</p>}
        </div>
      )}

      <div className="hh-question-actions">
        <button
          type="button"
          disabled={report === '正在提交...' || report === '已提交给家长'}
          onClick={() => void handleReport()}
        >
          {report || '🚩 一键报错'}
        </button>
        {!locked && (
          <button
            type="button"
            onClick={() => onComplete({ firstTryOk: false, skipped: true })}
          >
            ⏭️ 跳过此题
          </button>
        )}
        {locked && (
          <button
            type="button"
            className="hh-next-btn"
            disabled={lockSeconds > 0}
            onClick={() => onComplete({ firstTryOk: Boolean(firstTryOk), skipped: false })}
          >
            {lockSeconds > 0 ? `请精读解析 (${lockSeconds}s)` : '下一题 →'}
          </button>
        )}
      </div>
    </div>
  )
}

function OptionalPromptCards({ cards }: { cards: PracticeQuestion[] }) {
  const [openIdx, setOpenIdx] = useState<Record<number, boolean>>({})
  if (!cards.length) return null
  return (
    <div className="hh-prompt-bonus">
      <h4>💬 课本延伸想一想（可选彩蛋 · 不计分）</h4>
      {cards.map((card, i) => (
        <div key={i} className="hh-prompt-bonus-item">
          <p lang="el"><strong>{card.questionEl}</strong></p>
          <p className="hh-aside">{card.questionZhHint}</p>
          <button
            type="button"
            aria-expanded={Boolean(openIdx[i])}
            onClick={() => setOpenIdx(prev => ({ ...prev, [i]: !prev[i] }))}
          >
            {openIdx[i] ? '收起参考表达' : '看看可以怎么说'}
          </button>
          {openIdx[i] &&
            card.ideas?.map(idea => (
              <p key={idea.el} className="hh-aside">
                <b lang="el">{idea.el}</b>
                <br />
                {idea.zh}
              </p>
            ))}
        </div>
      ))}
    </div>
  )
}

export interface HistoryPracticeProps {
  lesson: HistoryLesson
  alreadyPassedToday?: {
    quizPassed: boolean
    quizTotal?: number
    quizFirstTryCorrect?: number
    quizSkipped?: number
  }
  audioStepsDone?: { zh: boolean; el: boolean }
  onQuizPassed?: (outcome: HistoryQuizOutcome) => void
}

export default function HistoryPractice({
  lesson,
  alreadyPassedToday,
  audioStepsDone,
  onQuizPassed,
}: HistoryPracticeProps) {
  const { objective, promptCards } = useMemo(
    () => splitLessonPractice(lesson.practice),
    [lesson.practice]
  )
  const skipLimit = useMemo(() => maxAllowedSkips(objective.length), [objective.length])

  const draftStorageKey = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    return `leon_history_quiz_draft:${today}:${lesson.id}`
  }, [lesson.id])

  const restoredDraft = useMemo(() => {
    if (alreadyPassedToday?.quizPassed || objective.length === 0) return null
    try {
      const raw = localStorage.getItem(draftStorageKey)
      if (!raw) return null
      const d = JSON.parse(raw)
      if (!d || typeof d !== 'object') return null
      if (!Array.isArray(d.queue) || d.queue.length === 0) return null
      const validPhase = d.phase === 'round1' || d.phase === 'retry_wrong' || d.phase === 'need_skips'
      if (!validPhase) return null
      return d as {
        phase: 'round1' | 'retry_wrong' | 'need_skips'
        queue: number[]
        cursor: number
        firstTryMap: Record<number, boolean>
        skippedList: number[]
        wrongQueue: number[]
      }
    } catch {
      return null
    }
  }, [alreadyPassedToday?.quizPassed, draftStorageKey, objective.length])

  // 'idle_passed' | 'round1' | 'retry_wrong' | 'need_skips' | 'done'
  const [phase, setPhase] = useState<'idle_passed' | 'round1' | 'retry_wrong' | 'need_skips' | 'done'>(() =>
    alreadyPassedToday?.quizPassed ? 'idle_passed' : restoredDraft?.phase || 'round1'
  )
  const [queue, setQueue] = useState<number[]>(() =>
    restoredDraft?.queue || objective.map((_, idx) => idx)
  )
  const [cursor, setCursor] = useState(() => restoredDraft?.cursor || 0)
  const [runNonce, setRunNonce] = useState(0)
  const [firstTryMap, setFirstTryMap] = useState<Record<number, boolean>>(
    () => restoredDraft?.firstTryMap || {}
  )
  const [skippedSet, setSkippedSet] = useState<Set<number>>(
    () => new Set(restoredDraft?.skippedList || [])
  )
  const [wrongQueue, setWrongQueue] = useState<number[]>(() => restoredDraft?.wrongQueue || [])
  const [finalOutcome, setFinalOutcome] = useState<HistoryQuizOutcome | null>(null)

  // 持久化首轮答题进度草稿，防止小测中途答错后刷新页面洗白首答正确率
  useEffect(() => {
    if (alreadyPassedToday?.quizPassed || phase === 'idle_passed' || phase === 'done') {
      try {
        localStorage.removeItem(draftStorageKey)
      } catch {}
      return
    }
    if (Object.keys(firstTryMap).length > 0 || cursor > 0 || phase !== 'round1') {
      try {
        localStorage.setItem(
          draftStorageKey,
          JSON.stringify({
            phase,
            queue,
            cursor,
            firstTryMap,
            skippedList: Array.from(skippedSet),
            wrongQueue,
          })
        )
      } catch {}
    }
  }, [
    alreadyPassedToday?.quizPassed,
    draftStorageKey,
    phase,
    queue,
    cursor,
    firstTryMap,
    skippedSet,
    wrongQueue,
  ])

  // 若云端状态在页面打开后才水合回来（尚未开始作答且今天已过关），平滑切到已过关展示态
  useEffect(() => {
    if (
      alreadyPassedToday?.quizPassed &&
      phase === 'round1' &&
      cursor === 0 &&
      Object.keys(firstTryMap).length === 0
    ) {
      setPhase('idle_passed')
    }
  }, [alreadyPassedToday?.quizPassed, phase, cursor, firstTryMap])

  const resetFullRun = () => {
    setPhase('round1')
    setQueue(objective.map((_, idx) => idx))
    setCursor(0)
    setRunNonce(n => n + 1)
    setFirstTryMap({})
    setSkippedSet(new Set())
    setWrongQueue([])
    setFinalOutcome(null)
  }

  const finishAndPass = (
    nextFirstTryMap: Record<number, boolean>,
    nextSkippedSet: Set<number>
  ) => {
    try {
      localStorage.removeItem(draftStorageKey)
    } catch {}
    const firstTryCorrect = Object.values(nextFirstTryMap).filter(Boolean).length
    const outcome: HistoryQuizOutcome = {
      total: objective.length,
      firstTryCorrect,
      skipped: nextSkippedSet.size,
      passedAt: new Date().toISOString(),
    }
    setFinalOutcome(outcome)
    setPhase('done')
    onQuizPassed?.(outcome)
  }

  const handleStepComplete = (res: QuestionAttemptResult) => {
    const qIdx = queue[cursor]
    const nextFirstTry = { ...firstTryMap }
    const nextSkipped = new Set(skippedSet)
    let nextWrong = [...wrongQueue]

    if (phase === 'round1') {
      if (res.skipped) {
        nextFirstTry[qIdx] = false
        nextSkipped.add(qIdx)
      } else {
        const effectiveOk = nextFirstTry[qIdx] === false ? false : res.firstTryOk
        nextFirstTry[qIdx] = effectiveOk
        nextSkipped.delete(qIdx)
        if (!effectiveOk && !nextWrong.includes(qIdx)) {
          nextWrong.push(qIdx)
        }
      }
      setFirstTryMap(nextFirstTry)
      setSkippedSet(nextSkipped)
      setWrongQueue(nextWrong)

      if (cursor + 1 < queue.length) {
        setCursor(cursor + 1)
        return
      }

      // 首轮结束：先检查跳过是否超限，再检查是否需要错题复考
      if (nextSkipped.size > skipLimit) {
        setPhase('need_skips')
        return
      }
      if (nextWrong.length > 0) {
        setPhase('retry_wrong')
        setQueue(nextWrong)
        setCursor(0)
        setWrongQueue([])
        setRunNonce(n => n + 1)
        return
      }
      finishAndPass(nextFirstTry, nextSkipped)
      return
    }

    // phase === 'retry_wrong'（复考刚才错题或补做跳过题）
    if (res.skipped) {
      nextSkipped.add(qIdx)
    } else {
      nextSkipped.delete(qIdx)
      if (!res.firstTryOk && !nextWrong.includes(qIdx)) {
        nextWrong.push(qIdx)
      }
    }
    setSkippedSet(nextSkipped)
    setWrongQueue(nextWrong)

    if (cursor + 1 < queue.length) {
      setCursor(cursor + 1)
      return
    }

    if (nextSkipped.size > skipLimit) {
      setPhase('need_skips')
      return
    }
    if (nextWrong.length > 0) {
      // 仍有没改对的题，继续仅复考剩余错题
      setQueue(nextWrong)
      setCursor(0)
      setWrongQueue([])
      setRunNonce(n => n + 1)
      return
    }
    finishAndPass(nextFirstTry, nextSkipped)
  }

  if (objective.length === 0) {
    return (
      <div className="hh-question">
        <p>本课暂无客观练习题。</p>
        <OptionalPromptCards cards={promptCards} />
      </div>
    )
  }

  if (phase === 'idle_passed') {
    const tag = formatHistoryQuizShortTag(alreadyPassedToday)
    return (
      <div className="hh-question hh-quiz-passed-box">
        <p className="hh-quiz-passed-title">
          ✅ 今日已完成本集官方练习册小测{tag ? `（${tag}，已锁账）` : ''}
        </p>
        {audioStepsDone && (!audioStepsDone.zh || !audioStepsDone.el) && (
          <p className="hh-aside">
            还差：{!audioStepsDone.zh && '中文故事版 100%'}
            {!audioStepsDone.zh && !audioStepsDone.el && ' + '}
            {!audioStepsDone.el && '希腊语磨耳朵版 100%'}，听完即可点亮今日历史故事任务。
          </p>
        )}
        <button type="button" onClick={resetFullRun}>
          再练一遍（自由复习，不改写首答率）
        </button>
        <OptionalPromptCards cards={promptCards} />
      </div>
    )
  }

  if (phase === 'need_skips') {
    const pendingIndices = Array.from(new Set([...Array.from(skippedSet), ...wrongQueue])).sort(
      (a, b) => a - b
    )
    return (
      <div className="hh-question hh-quiz-warn-box">
        <p>
          <strong>本集跳过了 {skippedSet.size} 题</strong>（共 {objective.length} 题，最多可跳过{' '}
          {skipLimit} 题），补做完这些题即可过关点亮！
        </p>
        <div className="hh-question-actions">
          <button
            type="button"
            className="hh-next-btn"
            onClick={() => {
              setPhase('retry_wrong')
              setQueue(pendingIndices)
              setCursor(0)
              setWrongQueue([])
              setRunNonce(n => n + 1)
            }}
          >
            补做这 {pendingIndices.length} 道题 →
          </button>
        </div>
      </div>
    )
  }

  if (phase === 'done') {
    const total = finalOutcome?.total ?? objective.length
    const ok = finalOutcome?.firstTryCorrect ?? 0
    const pct = total > 0 ? Math.round((ok / total) * 100) : 100
    const audioRemaining =
      audioStepsDone && (!audioStepsDone.zh || !audioStepsDone.el)
        ? `${!audioStepsDone.zh ? '中文故事版' : ''}${!audioStepsDone.zh && !audioStepsDone.el ? '和' : ''}${!audioStepsDone.el ? '希腊语磨耳朵版' : ''}`
        : ''
    return (
      <div className="hh-question hh-quiz-passed-box">
        <p className="hh-quiz-passed-title">
          🎉 本集官方练习册小测过关！本轮首答对 {ok}/{total} 题（{pct}%）
        </p>
        {audioRemaining ? (
          <p className="hh-aside">
            提示：再把「{audioRemaining}」以 1.0× 原速完整听完 100%，今日历史故事任务就会自动点亮！
          </p>
        ) : (
          <p className="hh-aside">
            中希双语 100% 听读 + 官方练习册小测已全部达成，今日历史故事任务与本集通关徽章已自动点亮！
          </p>
        )}
        <button type="button" onClick={resetFullRun}>
          再练一次（自由复习，不改写首答率）
        </button>
        <OptionalPromptCards cards={promptCards} />
      </div>
    )
  }

  const currentIdx = queue[cursor]
  const currentQ = objective[currentIdx]
  if (!currentQ) return null

  return (
    <>
      <p className="hh-caption">
        {phase === 'retry_wrong'
          ? `错题复考 · 第 ${cursor + 1} 题 / 共 ${queue.length} 题`
          : `官方练习册小测 · 第 ${cursor + 1} 题 / 共 ${queue.length} 题（课本第 ${lesson.textbookPages} 页 · 练习册第 ${lesson.workbookPages} 页）`}
      </p>
      <ObjectiveQuestionCard
        key={`${lesson.id}_${phase}_${runNonce}_${currentIdx}`}
        q={currentQ}
        id={`${lesson.id}_q${currentIdx + 1}`}
        lessonTitleZh={lesson.titleZh}
        isRetryRound={phase === 'retry_wrong'}
        onFirstAttemptLocked={(ok) => {
          if (phase !== 'round1') return
          setFirstTryMap(prev => (prev[currentIdx] === false ? prev : { ...prev, [currentIdx]: ok }))
        }}
        onComplete={handleStepComplete}
      />
    </>
  )
}
