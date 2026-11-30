import { useState, useEffect, useMemo, useCallback } from 'react'
import { fitnessGoals, metrics as weightApi, bodyMeasurements as measurementsApi, workouts as workoutsApi } from '../services/api'
import { getLocalGoals, saveLocalGoal, deleteLocalGoal, getLocalSchedules } from '../services/local-plan-store'
import { useAuth } from '../context/auth-context'

const GOAL_METRICS = [
  { value: 'weight', label: 'Target Body Weight', unit: 'kg' },
  { value: 'workouts_weekly', label: 'Weekly Workout Frequency', unit: 'workouts/wk' },
  { value: 'workouts_total', label: 'Total Completed Workouts', unit: 'workouts' },
  { value: 'volume_total', label: 'Total Training Volume', unit: 'kg' },
  { value: 'custom', label: 'Personal Performance Target', unit: 'pts/reps' },
]

export default function FitnessGoalsManager({ onGoalChange }) {
  const { user } = useAuth()
  const userId = user?.id || 'guest'

  const [goals, setGoals] = useState([])
  const [weights, setWeights] = useState([])
  const [measurements, setMeasurements] = useState([])
  const [completedWorkouts, setCompletedWorkouts] = useState([])
  const [scheduledWorkouts, setScheduledWorkouts] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  // Goal modal
  const [showGoalModal, setShowGoalModal] = useState(false)
  const [editingGoal, setEditingGoal] = useState(null)
  const [goalName, setGoalName] = useState('')
  const [goalMetric, setGoalMetric] = useState('weight')
  const [goalTarget, setGoalTarget] = useState(70)
  const [goalUnit, setGoalUnit] = useState('kg')
  const [goalDeadline, setGoalDeadline] = useState('')

  // Quick measurement log modal
  const [showMeasureModal, setShowMeasureModal] = useState(false)
  const [measureType, setMeasureType] = useState('weight')
  const [measureValue, setMeasureValue] = useState('')
  const [measureUnit, setMeasureUnit] = useState('kg')
  const [measureDate, setMeasureDate] = useState(new Date().toISOString().slice(0, 10))

  // Filter
  const [showArchived, setShowArchived] = useState(false)

  const loadAllData = useCallback(async (showLoader = false) => {
    try {
      if (showLoader) setLoading(true)
      const [localGList, remoteGoals, weightList, measureList, workoutList, schedList] = await Promise.all([
        getLocalGoals(userId).catch(() => []),
        fitnessGoals.list().catch(() => []),
        weightApi.list().catch(() => []),
        measurementsApi.list().catch(() => []),
        workoutsApi.list().catch(() => []),
        getLocalSchedules(userId).catch(() => []),
      ])

      // Merge local and remote goals (dedup by id)
      const combined = [...localGList]
      const localIds = new Set(localGList.map((g) => g.id))
      for (const rg of remoteGoals) {
        if (!localIds.has(rg.id)) {
          combined.push({
            id: rg.id,
            userId,
            name: rg.name,
            metric: rg.metric,
            targetValue: rg.targetValue,
            unit: rg.unit,
            deadline: rg.deadline,
            completedAt: rg.completedAt,
            isArchived: Boolean(rg.isArchived),
          })
        }
      }

      setGoals(combined)
      setWeights(weightList)
      setMeasurements(measureList)
      setCompletedWorkouts(workoutList)
      setScheduledWorkouts(schedList)
      setError('')
    } catch (err) {
      console.warn('Goals data load warning:', err)
      setError('Could not refresh cloud goals. Local records active.')
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    let ignore = false
    async function init() {
      try {
        const [localGList, remoteGoals, weightList, measureList, workoutList, schedList] = await Promise.all([
          getLocalGoals(userId).catch(() => []),
          fitnessGoals.list().catch(() => []),
          weightApi.list().catch(() => []),
          measurementsApi.list().catch(() => []),
          workoutsApi.list().catch(() => []),
          getLocalSchedules(userId).catch(() => []),
        ])

        const combined = [...localGList]
        const localIds = new Set(localGList.map((g) => g.id))
        for (const rg of remoteGoals) {
          if (!localIds.has(rg.id)) {
            combined.push({
              id: rg.id,
              userId,
              name: rg.name,
              metric: rg.metric,
              targetValue: rg.targetValue,
              unit: rg.unit,
              deadline: rg.deadline,
              completedAt: rg.completedAt,
              isArchived: Boolean(rg.isArchived),
            })
          }
        }

        if (!ignore) {
          setGoals(combined)
          setWeights(weightList)
          setMeasurements(measureList)
          setCompletedWorkouts(workoutList)
          setScheduledWorkouts(schedList)
          setError('')
        }
      } catch (err) {
        if (!ignore) {
          console.warn('Goals data load warning:', err)
          setError('Could not refresh cloud goals. Local records active.')
        }
      } finally {
        if (!ignore) {
          setLoading(false)
        }
      }
    }
    init()
    return () => { ignore = true }
  }, [userId])

  useEffect(() => {
    if (success) {
      const t = setTimeout(() => setSuccess(''), 4000)
      return () => clearTimeout(t)
    }
  }, [success])

  // Current metrics for calculations
  const latestWeight = useMemo(() => {
    if (!weights.length) return null
    const sorted = [...weights].sort((a, b) => b.date.localeCompare(a.date))
    return sorted[0].weight
  }, [weights])

  // Completed workouts this week
  const workoutsThisWeek = useMemo(() => {
    const now = new Date()
    const day = (now.getDay() + 6) % 7 // Monday=0
    const weekStart = new Date(now)
    weekStart.setDate(weekStart.getDate() - day)
    const weekStartStr = weekStart.toISOString().slice(0, 10)
    return completedWorkouts.filter((w) => w.date >= weekStartStr).length
  }, [completedWorkouts])

  // Total training volume (kg)
  const totalVolumeKg = useMemo(() => {
    let vol = 0
    for (const w of completedWorkouts) {
      for (const set of w.performedSets || []) {
        if (set.weightKg && set.reps) {
          vol += Number(set.weightKg) * Number(set.reps)
        }
      }
    }
    return Math.round(vol)
  }, [completedWorkouts])

  // Planned vs Completed completion rate
  const scheduledCount = scheduledWorkouts.length
  const completedCount = completedWorkouts.length
  const completionRate = scheduledCount > 0
    ? Math.min(100, Math.round((completedCount / scheduledCount) * 100))
    : 100

  // Calculate progress for each goal
  function getGoalProgress(goal) {
    if (goal.completedAt) return 100

    const target = Number(goal.targetValue) || 1

    if (goal.metric === 'weight') {
      const current = latestWeight || target
      if (target <= current) {
        // e.g. losing weight
        const startW = weights.length > 1 ? weights[0].weight : current
        const progress = startW !== target ? ((startW - current) / (startW - target)) * 100 : 100
        return Math.max(0, Math.min(100, Math.round(progress)))
      } else {
        // gaining weight
        const startW = weights.length > 1 ? weights[0].weight : current
        const progress = startW !== target ? ((current - startW) / (target - startW)) * 100 : 100
        return Math.max(0, Math.min(100, Math.round(progress)))
      }
    } else if (goal.metric === 'workouts_weekly' || goal.metric === 'workouts') {
      return Math.max(0, Math.min(100, Math.round((workoutsThisWeek / target) * 100)))
    } else if (goal.metric === 'workouts_total') {
      return Math.max(0, Math.min(100, Math.round((completedCount / target) * 100)))
    } else if (goal.metric === 'volume_total') {
      return Math.max(0, Math.min(100, Math.round((totalVolumeKg / target) * 100)))
    } else {
      const current = goal.currentValue || 0
      return Math.max(0, Math.min(100, Math.round((current / target) * 100)))
    }
  }

  function getGoalCurrentDisplay(goal) {
    if (goal.metric === 'weight') return latestWeight !== null ? `${latestWeight} kg` : 'Not recorded'
    if (goal.metric === 'workouts_weekly' || goal.metric === 'workouts') return `${workoutsThisWeek} workouts`
    if (goal.metric === 'workouts_total') return `${completedCount} completed`
    if (goal.metric === 'volume_total') return `${totalVolumeKg.toLocaleString()} kg`
    return `${goal.currentValue || 0} ${goal.unit}`
  }

  // Create or Update Goal
  async function handleSaveGoal() {
    if (!goalName.trim()) {
      setError('Please provide a goal name.')
      return
    }

    try {
      const payload = {
        id: editingGoal ? editingGoal.id : crypto.randomUUID(),
        name: goalName.trim(),
        metric: goalMetric,
        targetValue: Number(goalTarget),
        unit: goalUnit,
        deadline: goalDeadline || null,
        completedAt: editingGoal?.completedAt || null,
        isArchived: Boolean(editingGoal?.isArchived),
      }

      await saveLocalGoal(payload, userId)
      await fitnessGoals.add(payload).catch(() => {})

      setSuccess(`Goal "${payload.name}" saved successfully.`)
      setShowGoalModal(false)
      setEditingGoal(null)
      await loadAllData()
      if (onGoalChange) onGoalChange()
    } catch (err) {
      setError(err.message || 'Failed to save goal.')
    }
  }

  async function handleToggleAchieved(goal) {
    try {
      const updated = {
        ...goal,
        completedAt: goal.completedAt ? null : new Date().toISOString(),
      }
      await saveLocalGoal(updated, userId)
      setSuccess(updated.completedAt ? `Marked "${goal.name}" as Achieved! 🎉` : `Reopened "${goal.name}".`)
      await loadAllData()
    } catch (err) {
      setError(err.message || 'Failed to update goal.')
    }
  }

  async function handleToggleArchive(goal) {
    try {
      const updated = {
        ...goal,
        isArchived: !goal.isArchived,
      }
      await saveLocalGoal(updated, userId)
      setSuccess(updated.isArchived ? `Goal archived.` : `Goal unarchived.`)
      await loadAllData()
    } catch (err) {
      setError(err.message || 'Failed to archive goal.')
    }
  }

  async function handleDeleteGoal(goalId) {
    try {
      await deleteLocalGoal(goalId, userId)
      await fitnessGoals.remove(goalId).catch(() => {})
      setSuccess('Goal deleted.')
      await loadAllData()
    } catch (err) {
      setError(err.message || 'Failed to delete goal.')
    }
  }

  // Record body weight / measurement
  async function handleSaveMeasurement() {
    if (!measureValue || Number(measureValue) <= 0) {
      setError('Please enter a valid positive number.')
      return
    }

    try {
      if (measureType === 'weight') {
        await weightApi.add({
          weight: Number(measureValue),
          date: measureDate,
        })
        setSuccess(`Recorded weight: ${measureValue} kg.`)
      } else {
        await measurementsApi.add({
          measurementType: measureType,
          value: Number(measureValue),
          unit: measureUnit,
          measuredOn: measureDate,
        })
        setSuccess(`Recorded ${measureType}: ${measureValue} ${measureUnit}.`)
      }

      setShowMeasureModal(false)
      setMeasureValue('')
      await loadAllData()
      if (onGoalChange) onGoalChange()
    } catch (err) {
      setError(err.message || 'Failed to log measurement.')
    }
  }

  function openEditGoal(goal) {
    setEditingGoal(goal)
    setGoalName(goal.name)
    setGoalMetric(goal.metric)
    setGoalTarget(goal.targetValue)
    setGoalUnit(goal.unit)
    setGoalDeadline(goal.deadline || '')
    setShowGoalModal(true)
  }

  function openNewGoal() {
    setEditingGoal(null)
    setGoalName('')
    setGoalMetric('weight')
    setGoalTarget(70)
    setGoalUnit('kg')
    setGoalDeadline('')
    setShowGoalModal(true)
  }

  const filteredGoals = goals.filter((g) => (showArchived ? g.isArchived : !g.isArchived))

  return (
    <div className="space-y-6">
      {/* Notifications */}
      {error && <p role="alert" className="rounded-xl border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200">{error}</p>}
      {success && <p role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 p-3 text-sm text-emerald-200">{success}</p>}

      {/* Goal Modal */}
      {showGoalModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-cyan-200/20 bg-[#0a1222] p-6 text-white shadow-2xl">
            <h3 className="text-xl font-bold">{editingGoal ? 'Edit Goal' : 'Create Personal Fitness Goal'}</h3>
            <p className="mt-1 text-xs text-gray-400">Set quantifiable, achievable targets for your fitness journey</p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs text-gray-400">Goal Title</label>
                <input
                  type="text"
                  className="input mt-1 min-h-10 text-sm"
                  placeholder="e.g. Reach 72kg, 4 workouts per week"
                  value={goalName}
                  onChange={(e) => setGoalName(e.target.value)}
                />
              </div>

              <div>
                <label className="text-xs text-gray-400">Goal Type</label>
                <select
                  className="input mt-1 min-h-10 text-sm"
                  value={goalMetric}
                  onChange={(e) => {
                    const found = GOAL_METRICS.find((m) => m.value === e.target.value)
                    setGoalMetric(e.target.value)
                    if (found) setGoalUnit(found.unit)
                  }}
                >
                  {GOAL_METRICS.map((m) => (
                    <option key={m.value} value={m.value}>{m.label}</option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-400">Target Value</label>
                  <input
                    type="number"
                    step="0.5"
                    className="input mt-1 min-h-10 text-sm"
                    value={goalTarget}
                    onChange={(e) => setGoalTarget(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-400">Unit</label>
                  <input
                    type="text"
                    className="input mt-1 min-h-10 text-sm"
                    value={goalUnit}
                    onChange={(e) => setGoalUnit(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <label className="text-xs text-gray-400">Target Date / Deadline (Optional)</label>
                <input
                  type="date"
                  className="input mt-1 min-h-10 text-sm"
                  value={goalDeadline}
                  onChange={(e) => setGoalDeadline(e.target.value)}
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button type="button" className="btn-ghost min-h-10 text-xs" onClick={() => setShowGoalModal(false)}>
                Cancel
              </button>
              <button type="button" className="btn min-h-10 text-xs" onClick={handleSaveGoal}>
                Save Goal
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick Measurement Modal */}
      {showMeasureModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-cyan-200/20 bg-[#0a1222] p-6 text-white shadow-2xl">
            <h3 className="text-xl font-bold">Log Body Measurement</h3>
            <div className="mt-4 space-y-3">
              <div>
                <label className="text-xs text-gray-400">Metric</label>
                <select
                  className="input mt-1 min-h-10 text-sm"
                  value={measureType}
                  onChange={(e) => {
                    setMeasureType(e.target.value)
                    setMeasureUnit(e.target.value === 'weight' ? 'kg' : 'cm')
                  }}
                >
                  <option value="weight">Body Weight (kg)</option>
                  <option value="waist">Waist</option>
                  <option value="chest">Chest</option>
                  <option value="arm">Arm / Bicep</option>
                  <option value="thigh">Thigh</option>
                  <option value="hip">Hip</option>
                  <option value="neck">Neck</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-400">Value</label>
                  <input
                    type="number"
                    step="0.1"
                    className="input mt-1 min-h-10 text-sm"
                    placeholder="e.g. 74.5"
                    value={measureValue}
                    onChange={(e) => setMeasureValue(e.target.value)}
                    autoFocus
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-400">Unit</label>
                  <select
                    className="input mt-1 min-h-10 text-sm"
                    value={measureUnit}
                    onChange={(e) => setMeasureUnit(e.target.value)}
                  >
                    {measureType === 'weight' ? (
                      <option value="kg">kg</option>
                    ) : (
                      <>
                        <option value="cm">cm</option>
                        <option value="in">inches</option>
                      </>
                    )}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs text-gray-400">Date</label>
                <input
                  type="date"
                  className="input mt-1 min-h-10 text-sm"
                  value={measureDate}
                  onChange={(e) => setMeasureDate(e.target.value)}
                />
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-3">
              <button type="button" className="btn-ghost min-h-10 text-xs" onClick={() => setShowMeasureModal(false)}>
                Cancel
              </button>
              <button type="button" className="btn min-h-10 text-xs" onClick={handleSaveMeasurement}>
                Log Entry
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Stats Overview */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="card">
          <p className="text-xs text-gray-400">Latest Body Weight</p>
          <p className="mt-2 text-2xl font-extrabold sm:text-3xl text-white">
            {latestWeight !== null ? latestWeight : '—'}
            <span className="ml-1 text-xs font-medium text-gray-400">kg</span>
          </p>
        </div>
        <div className="card">
          <p className="text-xs text-gray-400">Workouts (This Week)</p>
          <p className="mt-2 text-2xl font-extrabold sm:text-3xl text-cyan-300">
            {workoutsThisWeek}
            <span className="ml-1 text-xs font-medium text-gray-400">sessions</span>
          </p>
        </div>
        <div className="card">
          <p className="text-xs text-gray-400">Total Completed</p>
          <p className="mt-2 text-2xl font-extrabold sm:text-3xl text-emerald-400">
            {completedCount}
            <span className="ml-1 text-xs font-medium text-gray-400">({completionRate}% rate)</span>
          </p>
        </div>
        <div className="card">
          <p className="text-xs text-gray-400">Cumulative Volume</p>
          <p className="mt-2 text-2xl font-extrabold sm:text-3xl text-violet-300">
            {totalVolumeKg > 0 ? totalVolumeKg.toLocaleString() : '0'}
            <span className="ml-1 text-xs font-medium text-gray-400">kg</span>
          </p>
        </div>
      </div>

      {/* Progress & Goals Management Bar */}
      <div className="system-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-bold text-lg text-white">Personal Fitness Goals</h2>
            {loading && <span className="text-xs text-cyan-400">Updating...</span>}
          </div>
          <p className="text-xs text-gray-400">
            {goals.filter((g) => !g.isArchived && !g.completedAt).length} active goals · {measurements.length} metric logs recorded
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="btn-ghost min-h-9 px-3 text-xs"
          >
            {showArchived ? 'View Active Goals' : 'View Archived Goals'}
          </button>
          <button
            type="button"
            onClick={() => setShowMeasureModal(true)}
            className="btn-ghost min-h-9 px-3 text-xs border-cyan-200/20 text-cyan-200 hover:text-white"
          >
            + Log Body Metric
          </button>
          <button
            type="button"
            onClick={openNewGoal}
            className="btn min-h-9 px-3 text-xs"
          >
            + New Fitness Goal
          </button>
        </div>
      </div>

      {/* Goals List */}
      {filteredGoals.length === 0 ? (
        <div className="system-panel rounded-2xl p-8 text-center text-sm text-gray-400">
          <span className="text-3xl">🎯</span>
          <p className="mt-2 font-semibold text-white">
            {showArchived ? 'No archived fitness goals.' : 'No active fitness goals yet.'}
          </p>
          <p className="mt-1 text-xs text-gray-500">
            Set target weight, weekly sessions, or lifting volume to track your progress visually.
          </p>
          {!showArchived && (
            <button
              type="button"
              onClick={openNewGoal}
              className="btn mt-4 min-h-9 text-xs"
            >
              Set Your First Goal
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredGoals.map((goal) => {
            const pct = getGoalProgress(goal)
            const isAchieved = Boolean(goal.completedAt)

            return (
              <div
                key={goal.id}
                className={`system-panel flex flex-col justify-between rounded-xl p-4 transition ${
                  isAchieved ? 'border-emerald-500/30 bg-emerald-950/20' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-200">
                      {goal.metric.replace('_', ' ')}
                    </span>
                    {isAchieved ? (
                      <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                        ✓ Achieved
                      </span>
                    ) : (
                      <span className="text-[10px] text-gray-400">
                        {goal.deadline ? `Target: ${goal.deadline}` : 'No deadline'}
                      </span>
                    )}
                  </div>

                  <h3 className="mt-2 font-bold text-base text-white">{goal.name}</h3>

                  <div className="mt-3 flex items-baseline justify-between text-xs">
                    <span className="text-gray-400">Current: {getGoalCurrentDisplay(goal)}</span>
                    <span className="font-bold text-white">Target: {goal.targetValue} {goal.unit}</span>
                  </div>

                  {/* Progress Bar */}
                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full transition-all duration-500 ${
                        isAchieved ? 'bg-emerald-400' : pct >= 75 ? 'bg-cyan-400' : 'bg-amber-400'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="mt-1 text-right text-[10px] text-gray-400">{pct}% achieved</div>
                </div>

                {/* Actions */}
                <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-2.5 text-xs">
                  <button
                    type="button"
                    onClick={() => handleToggleAchieved(goal)}
                    className={`font-semibold hover:underline ${
                      isAchieved ? 'text-gray-400' : 'text-emerald-300'
                    }`}
                  >
                    {isAchieved ? 'Reopen Goal' : '✓ Mark Achieved'}
                  </button>

                  <div className="flex gap-2 text-gray-400">
                    <button type="button" onClick={() => openEditGoal(goal)} className="hover:text-white">
                      Edit
                    </button>
                    <button type="button" onClick={() => handleToggleArchive(goal)} className="hover:text-white">
                      {goal.isArchived ? 'Unarchive' : 'Archive'}
                    </button>
                    <button type="button" onClick={() => handleDeleteGoal(goal.id)} className="text-red-400 hover:text-red-300">
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
