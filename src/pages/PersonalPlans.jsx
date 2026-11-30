import { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/auth-context'
import ExercisePickerModal from '../components/ExercisePickerModal'
import {
  saveLocalPlan,
  duplicateLocalPlan,
  deleteLocalPlan,
  setActiveLocalPlan,
  archiveLocalPlan,
  seedStarterTemplatesIfEmpty,
  subscribeSyncStatus,
  syncPendingQueue,
  propagatePlanToFutureSchedules,
  createDefaultWeek,
} from '../services/local-plan-store'
import { PLAN_TEMPLATES } from '../services/plan-templates'

const OBJECTIVES = [
  { value: 'muscle_building', label: 'Muscle Building' },
  { value: 'fat_loss', label: 'Fat Loss' },
  { value: 'strength', label: 'Strength' },
  { value: 'endurance', label: 'Endurance' },
  { value: 'general_fitness', label: 'General Fitness' },
  { value: 'athletic', label: 'Athletic Performance' },
  { value: 'custom', label: 'Custom Routine' },
]

const DIFFICULTIES = ['Beginner', 'Intermediate', 'Advanced']

export default function PersonalPlans() {
  const { user } = useAuth()
  const userId = user?.id || 'guest'

  const [plans, setPlans] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [syncState, setSyncState] = useState('synced')

  // Editor mode state
  const [activePlan, setActivePlan] = useState(null)
  const [isEditing, setIsEditing] = useState(false)
  const [selectedDayIndex, setSelectedDayIndex] = useState(0)

  // Exercise Picker modal
  const [pickerOpen, setPickerOpen] = useState(false)
  const [replacingIndex, setReplacingIndex] = useState(null)

  // Templates modal
  const [showTemplatesModal, setShowTemplatesModal] = useState(false)

  // Schedule modal
  const [showScheduleModal, setShowScheduleModal] = useState(false)
  const [scheduleWeeks, setScheduleWeeks] = useState(4)
  const [targetPlanForSchedule, setTargetPlanForSchedule] = useState(null)

  // Delete confirmation
  const [planToDelete, setPlanToDelete] = useState(null)

  // View filter
  const [showArchived, setShowArchived] = useState(false)

  const loadPlans = useCallback(async (showLoader = false) => {
    try {
      if (showLoader) setLoading(true)
      const list = await seedStarterTemplatesIfEmpty(userId)
      setPlans(list)
      setError('')
    } catch (err) {
      console.error('Failed to load personal plans:', err)
      setError('Could not load your personal plans. Local database is active.')
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    let ignore = false
    async function init() {
      try {
        const list = await seedStarterTemplatesIfEmpty(userId)
        if (!ignore) {
          setPlans(list)
          setError('')
        }
      } catch (err) {
        if (!ignore) {
          console.error('Failed to load personal plans:', err)
          setError('Could not load your personal plans. Local database is active.')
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
    const unsubscribe = subscribeSyncStatus((event) => {
      setSyncState(event.status)
    })
    return unsubscribe
  }, [])

  // Auto-dismiss alerts
  useEffect(() => {
    if (success) {
      const timer = setTimeout(() => setSuccess(''), 4000)
      return () => clearTimeout(timer)
    }
  }, [success])

  // Plan actions
  async function handleCreateNewPlan() {
    const newPlan = {
      name: 'My Custom Plan',
      description: 'Personal custom workout routine',
      objective: 'general_fitness',
      difficulty: 'Intermediate',
      startDate: new Date().toISOString().slice(0, 10),
      endDate: null,
      isActive: plans.length === 0,
      isArchived: false,
      weeklyStructure: createDefaultWeek(),
    }
    setActivePlan(newPlan)
    setIsEditing(true)
    setSelectedDayIndex(0)
  }

  function handleCreateFromTemplate(template) {
    const newPlan = {
      ...template,
      id: crypto.randomUUID(),
      name: `${template.name} (Custom)`,
      isActive: false,
      isArchived: false,
      weeklyStructure: template.weeklyStructure.map((day) => ({
        ...day,
        exercises: (day.exercises || []).map((ex) => ({ ...ex, id: crypto.randomUUID() })),
      })),
    }
    setActivePlan(newPlan)
    setIsEditing(true)
    setSelectedDayIndex(0)
    setShowTemplatesModal(false)
  }

  async function handleSavePlan(propagateToCalendar = false) {
    if (!activePlan.name.trim()) {
      setError('Plan name cannot be empty.')
      return
    }

    try {
      setError('')
      const saved = await saveLocalPlan(activePlan, userId)
      setSuccess(`Plan "${saved.name}" saved successfully.`)

      if (propagateToCalendar) {
        await propagatePlanToFutureSchedules(saved, userId, new Date().toISOString().slice(0, 10), 4)
        setSuccess(`Plan saved and propagated to the next 4 weeks on your Calendar.`)
      }

      setIsEditing(false)
      setActivePlan(null)
      await loadPlans()
    } catch (err) {
      console.error('Save failed:', err)
      setError(err.message || 'Failed to save plan.')
    }
  }

  async function handleDuplicate(plan) {
    try {
      await duplicateLocalPlan(plan.id, userId)
      setSuccess(`Duplicated "${plan.name}".`)
      await loadPlans()
    } catch (err) {
      setError(err.message || 'Failed to duplicate plan.')
    }
  }

  async function handleToggleActive(plan) {
    try {
      await setActiveLocalPlan(plan.id, userId)
      setSuccess(`Activated "${plan.name}".`)
      await loadPlans()
    } catch (err) {
      setError(err.message || 'Failed to set active plan.')
    }
  }

  async function handleToggleArchive(plan) {
    try {
      await archiveLocalPlan(plan.id, !plan.isArchived, userId)
      setSuccess(`Plan ${plan.isArchived ? 'unarchived' : 'archived'}.`)
      await loadPlans()
    } catch (err) {
      setError(err.message || 'Failed to archive plan.')
    }
  }

  async function handleDeleteConfirmed() {
    if (!planToDelete) return
    try {
      await deleteLocalPlan(planToDelete.id, userId)
      setSuccess(`Deleted "${planToDelete.name}".`)
      setPlanToDelete(null)
      await loadPlans()
    } catch (err) {
      setError(err.message || 'Failed to delete plan.')
    }
  }

  async function handleScheduleConfirm() {
    if (!targetPlanForSchedule) return
    try {
      await propagatePlanToFutureSchedules(
        targetPlanForSchedule,
        userId,
        new Date().toISOString().slice(0, 10),
        scheduleWeeks
      )
      setSuccess(`Scheduled "${targetPlanForSchedule.name}" for the next ${scheduleWeeks} weeks on your calendar!`)
      setShowScheduleModal(false)
      setTargetPlanForSchedule(null)
    } catch (err) {
      setError(err.message || 'Failed to schedule plan.')
    }
  }

  async function handleManualSync() {
    try {
      setSyncState('syncing')
      const res = await syncPendingQueue(userId)
      setSuccess(`Synced with cloud (${res.synced} items synchronized).`)
      await loadPlans()
    } catch (err) {
      setError('Sync failed: ' + (err.message || 'Check network connection'))
    }
  }

  // -------------------------------------------------------------------------
  // Editor sub-handlers
  // -------------------------------------------------------------------------
  const currentDay = activePlan?.weeklyStructure?.[selectedDayIndex] || {
    dayName: 'Monday',
    isRestDay: false,
    instructions: '',
    exercises: [],
  }

  function updateActivePlan(fields) {
    setActivePlan((prev) => ({ ...prev, ...fields }))
  }

  function updateCurrentDay(dayPatch) {
    setActivePlan((prev) => {
      const days = [...prev.weeklyStructure]
      days[selectedDayIndex] = { ...days[selectedDayIndex], ...dayPatch }
      return { ...prev, weeklyStructure: days }
    })
  }

  function handleExerciseSelected(exercise) {
    if (replacingIndex !== null) {
      // Replace existing exercise
      const exercises = [...currentDay.exercises]
      exercises[replacingIndex] = {
        ...exercises[replacingIndex],
        exerciseId: exercise.id,
        name: exercise.name,
      }
      updateCurrentDay({ exercises })
      setReplacingIndex(null)
    } else {
      // Add new exercise
      const newEx = {
        id: crypto.randomUUID(),
        exerciseId: exercise.id,
        name: exercise.name,
        sets: 3,
        reps: '10',
        restSeconds: 60,
        durationSeconds: null,
        notes: '',
        order: currentDay.exercises.length,
      }
      updateCurrentDay({ exercises: [...currentDay.exercises, newEx] })
    }
  }

  function handleExerciseFieldChange(exIndex, field, value) {
    const exercises = [...currentDay.exercises]
    exercises[exIndex] = { ...exercises[exIndex], [field]: value }
    updateCurrentDay({ exercises })
  }

  function handleMoveExercise(index, direction) {
    const exercises = [...currentDay.exercises]
    const target = index + direction
    if (target < 0 || target >= exercises.length) return
    const temp = exercises[index]
    exercises[index] = exercises[target]
    exercises[target] = temp
    // update order indices
    exercises.forEach((ex, i) => { ex.order = i })
    updateCurrentDay({ exercises })
  }

  function handleRemoveExercise(index) {
    const exercises = currentDay.exercises.filter((_, i) => i !== index)
    exercises.forEach((ex, i) => { ex.order = i })
    updateCurrentDay({ exercises })
  }

  // Filtered plan list
  const filteredPlans = plans.filter((p) => (showArchived ? p.isArchived : !p.isArchived))

  return (
    <div className="page-enter mx-auto max-w-6xl space-y-6 pb-12">
      {/* Exercise Picker Modal */}
      <ExercisePickerModal
        isOpen={pickerOpen}
        onClose={() => { setPickerOpen(false); setReplacingIndex(null) }}
        onSelect={handleExerciseSelected}
        title={replacingIndex !== null ? 'Replace Exercise' : 'Add Exercise to Workout'}
      />

      {/* Delete Confirmation Modal */}
      {planToDelete && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-red-500/20 bg-[#0d1525] p-6 text-white shadow-2xl">
            <h3 className="text-xl font-bold text-red-200">Delete Workout Plan</h3>
            <p className="mt-2 text-sm text-gray-300">
              Are you sure you want to delete <strong className="text-white">"{planToDelete.name}"</strong>?
            </p>
            <p className="mt-2 rounded-lg bg-red-500/10 p-2.5 text-xs text-red-300">
              Note: Previously completed workout history and gym logs will remain completely safe and untouched.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" className="btn-ghost min-h-10 text-xs" onClick={() => setPlanToDelete(null)}>
                Cancel
              </button>
              <button type="button" className="btn min-h-10 bg-red-600 hover:bg-red-500 text-xs" onClick={handleDeleteConfirmed}>
                Confirm Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Templates Modal */}
      {showTemplatesModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-2xl border border-cyan-200/20 bg-[#0a1222] p-5 text-white shadow-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-xl font-bold">Starter Plan Templates</h3>
                <p className="mt-0.5 text-xs text-gray-400">Choose a proven training template to customize</p>
              </div>
              <button type="button" onClick={() => setShowTemplatesModal(false)} className="rounded-lg p-2 text-gray-400 hover:text-white">
                ✕
              </button>
            </div>
            <div className="mt-4 grid gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
              {PLAN_TEMPLATES.map((tpl) => (
                <div key={tpl.templateId} className="flex flex-col justify-between rounded-xl border border-white/10 bg-white/[0.03] p-4 transition hover:border-cyan-200/30">
                  <div>
                    <div className="flex items-center justify-between">
                      <h4 className="font-bold text-cyan-200">{tpl.name}</h4>
                      <span className="rounded bg-white/10 px-2 py-0.5 text-[10px] text-gray-300">{tpl.difficulty}</span>
                    </div>
                    <p className="mt-2 text-xs text-gray-300 leading-relaxed">{tpl.description}</p>
                    <p className="mt-3 text-[11px] text-gray-400">
                      Training days: {tpl.weeklyStructure.filter((d) => !d.isRestDay).length} · Rest days: {tpl.weeklyStructure.filter((d) => d.isRestDay).length}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCreateFromTemplate(tpl)}
                    className="btn mt-4 min-h-9 w-full text-xs"
                  >
                    Use This Template
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Schedule to Calendar Modal */}
      {showScheduleModal && targetPlanForSchedule && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-cyan-200/20 bg-[#0d1627] p-6 text-white shadow-2xl">
            <h3 className="text-xl font-bold">Schedule Plan to Calendar</h3>
            <p className="mt-2 text-sm text-gray-300">
              Apply <strong className="text-cyan-200">"{targetPlanForSchedule.name}"</strong> to your workout calendar starting today.
            </p>
            <div className="mt-4 space-y-2">
              <label className="text-xs text-gray-400">Duration to schedule:</label>
              <select
                className="input min-h-10 text-sm"
                value={scheduleWeeks}
                onChange={(e) => setScheduleWeeks(Number(e.target.value))}
              >
                <option value={2}>Next 2 Weeks</option>
                <option value={4}>Next 4 Weeks (1 Month)</option>
                <option value={8}>Next 8 Weeks (2 Months)</option>
                <option value={12}>Next 12 Weeks (3 Months)</option>
              </select>
            </div>
            <p className="mt-3 text-xs text-gray-400">
              ✓ Only upcoming scheduled slots are created. Completed historical workouts are strictly preserved.
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" className="btn-ghost min-h-10 text-xs" onClick={() => setShowScheduleModal(false)}>
                Cancel
              </button>
              <button type="button" className="btn min-h-10 text-xs" onClick={handleScheduleConfirm}>
                Confirm & Schedule
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header Banner */}
      <header className="hero-panel relative overflow-hidden p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-game text-xs text-xp">PERSONAL FITNESS SYSTEM</p>
            <h1 className="mt-2 text-3xl font-extrabold sm:text-4xl">Personal Workout Plans</h1>
            <p className="mt-2 max-w-2xl text-sm text-gray-300">
              Design, customize, and manage your weekly workout routines without AI dependency. Works offline with automatic cloud synchronization.
            </p>
          </div>
          {/* Sync Status Badge */}
          <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                syncState === 'synced'
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.5)]'
                  : syncState === 'pending_sync' || syncState === 'saved_locally'
                  ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.5)]'
                  : syncState === 'sync_failed'
                  ? 'bg-rose-400'
                  : 'bg-cyan-400 animate-pulse'
              }`}
            />
            <span className="capitalize text-gray-300">
              {syncState === 'synced'
                ? 'Synced'
                : syncState === 'saved_locally'
                ? 'Saved locally'
                : syncState === 'pending_sync'
                ? 'Pending sync'
                : syncState === 'sync_failed'
                ? 'Sync failed'
                : 'Syncing…'}
            </span>
            <button
              type="button"
              onClick={handleManualSync}
              title="Synchronize local changes now"
              className="ml-2 rounded border border-white/15 px-2 py-0.5 text-[10px] text-gray-300 hover:bg-white/10"
            >
              Sync
            </button>
          </div>
        </div>
      </header>

      {/* Notification Alerts */}
      {error && (
        <div role="alert" className="rounded-xl border border-red-400/20 bg-red-400/10 p-3 text-sm text-red-200">
          {error}
        </div>
      )}
      {success && (
        <div role="status" className="rounded-xl border border-emerald-400/20 bg-emerald-400/10 p-3 text-sm text-emerald-200">
          {success}
        </div>
      )}

      {/* Navigation Shortcuts */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => { setIsEditing(false); setActivePlan(null); setShowArchived(false) }}
            className={`btn-ghost min-h-9 px-3 text-xs ${!isEditing && !showArchived ? 'bg-white/10 text-white font-bold' : ''}`}
          >
            Active Plans ({plans.filter((p) => !p.isArchived).length})
          </button>
          <button
            type="button"
            onClick={() => { setIsEditing(false); setActivePlan(null); setShowArchived(true) }}
            className={`btn-ghost min-h-9 px-3 text-xs ${!isEditing && showArchived ? 'bg-white/10 text-white font-bold' : ''}`}
          >
            Archived ({plans.filter((p) => p.isArchived).length})
          </button>
          <Link to="/calendar" className="btn-ghost min-h-9 px-3 text-xs text-cyan-200 hover:text-white">
            📅 View Calendar
          </Link>
        </div>

        {!isEditing && (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowTemplatesModal(true)}
              className="btn-ghost min-h-9 text-xs border-cyan-200/20 text-cyan-100 hover:border-cyan-200/40"
            >
              ★ Starter Templates
            </button>
            <button
              type="button"
              onClick={handleCreateNewPlan}
              className="btn min-h-9 text-xs"
            >
              + Create New Plan
            </button>
          </div>
        )}
      </div>

      {/* ------------------------------------------------------------------- */}
      {/* EDITING MODE                                                        */}
      {/* ------------------------------------------------------------------- */}
      {isEditing && activePlan ? (
        <section aria-label="Workout plan editor" className="space-y-6">
          {/* Editor Header / Meta fields */}
          <div className="system-panel rounded-2xl p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">Plan Builder</span>
                <h2 className="text-2xl font-extrabold text-white">{activePlan.name || 'Untitled Plan'}</h2>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => { setIsEditing(false); setActivePlan(null) }}
                  className="btn-ghost min-h-10 px-4 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => handleSavePlan(false)}
                  className="btn min-h-10 px-5 text-xs"
                >
                  Save Plan
                </button>
                <button
                  type="button"
                  onClick={() => handleSavePlan(true)}
                  className="btn min-h-10 bg-emerald-600 hover:bg-emerald-500 px-4 text-xs"
                  title="Saves plan and updates future workouts on your calendar"
                >
                  Save & Apply to Calendar
                </button>
              </div>
            </div>

            {/* Plan Info Inputs */}
            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="text-xs text-gray-400">Plan Name</label>
                <input
                  type="text"
                  className="input mt-1 min-h-10 text-sm"
                  value={activePlan.name}
                  onChange={(e) => updateActivePlan({ name: e.target.value })}
                  placeholder="e.g. 4-Day Strength & Muscle"
                />
              </div>

              <div>
                <label className="text-xs text-gray-400">Fitness Objective</label>
                <select
                  className="input mt-1 min-h-10 text-sm"
                  value={activePlan.objective}
                  onChange={(e) => updateActivePlan({ objective: e.target.value })}
                >
                  {OBJECTIVES.map((obj) => (
                    <option key={obj.value} value={obj.value}>{obj.label}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs text-gray-400">Difficulty</label>
                <select
                  className="input mt-1 min-h-10 text-sm"
                  value={activePlan.difficulty}
                  onChange={(e) => updateActivePlan({ difficulty: e.target.value })}
                >
                  {DIFFICULTIES.map((diff) => (
                    <option key={diff} value={diff}>{diff}</option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-4">
                <label className="text-xs text-gray-400">Description / Goals</label>
                <textarea
                  rows={2}
                  className="input mt-1 min-h-16 text-sm"
                  value={activePlan.description}
                  onChange={(e) => updateActivePlan({ description: e.target.value })}
                  placeholder="Describe your plan goals, focus muscle groups, or cycle duration..."
                />
              </div>
            </div>
          </div>

          {/* 7-DAY WEEKLY SCHEDULE EDITOR */}
          <div className="system-panel rounded-2xl p-5 sm:p-6">
            <h3 className="font-game text-xs text-xp">WEEKLY TRAINING STRUCTURE</h3>
            <p className="mt-1 text-xs text-gray-400">
              Customize exercises, target reps, sets, rest, or mark rest days for each day of the week.
            </p>

            {/* Day Selector Tabs */}
            <div className="mt-4 grid grid-cols-4 gap-1.5 sm:grid-cols-7">
              {activePlan.weeklyStructure.map((day, idx) => (
                <button
                  key={day.dayName}
                  type="button"
                  onClick={() => setSelectedDayIndex(idx)}
                  className={`flex flex-col items-center justify-center rounded-xl border p-2.5 transition text-center ${
                    selectedDayIndex === idx
                      ? 'border-cyan-300 bg-cyan-300/15 text-white font-bold'
                      : 'border-white/10 bg-white/[0.02] text-gray-400 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <span className="text-xs">{day.dayName.slice(0, 3)}</span>
                  <span className="mt-1 text-[10px]">
                    {day.isRestDay ? '💤 Rest' : `${day.exercises?.length || 0} Ex`}
                  </span>
                </button>
              ))}
            </div>

            {/* Selected Day Content */}
            <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.02] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <h4 className="text-lg font-bold text-white">{currentDay.dayName} Workout</h4>
                  <p className="mt-0.5 text-xs text-gray-400">
                    {currentDay.isRestDay ? 'Scheduled as a Rest & Recovery day' : `${currentDay.exercises.length} exercises programmed`}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-gray-300 hover:bg-white/10">
                    <input
                      type="checkbox"
                      checked={currentDay.isRestDay}
                      onChange={(e) => updateCurrentDay({ isRestDay: e.target.checked })}
                      className="rounded border-gray-600 text-cyan-400 focus:ring-0"
                    />
                    <span>Rest Day</span>
                  </label>

                  {!currentDay.isRestDay && (
                    <button
                      type="button"
                      onClick={() => setPickerOpen(true)}
                      className="btn min-h-9 px-3 text-xs"
                    >
                      + Add Exercise
                    </button>
                  )}
                </div>
              </div>

              {/* Day Instructions */}
              <div className="mt-3">
                <label className="text-xs text-gray-400">Day Instructions / Coaching Notes</label>
                <input
                  type="text"
                  className="input mt-1 min-h-9 text-xs"
                  value={currentDay.instructions || ''}
                  onChange={(e) => updateCurrentDay({ instructions: e.target.value })}
                  placeholder="e.g. Warm up 5 mins, prioritize chest squeeze, rest 90s between compound lifts..."
                />
              </div>

              {/* Exercises List */}
              {currentDay.isRestDay ? (
                <div className="my-6 rounded-xl border border-dashed border-white/15 p-8 text-center text-sm text-gray-400">
                  <span className="text-3xl">💤</span>
                  <p className="mt-2 font-semibold text-gray-300">Rest Day Scheduled</p>
                  <p className="mt-1 text-xs text-gray-500">
                    Active recovery, light stretching, mobility drills, or complete rest. Uncheck "Rest Day" above to program workouts.
                  </p>
                </div>
              ) : currentDay.exercises.length === 0 ? (
                <div className="my-6 rounded-xl border border-dashed border-white/15 p-8 text-center text-sm text-gray-400">
                  <span className="text-3xl">🏋️</span>
                  <p className="mt-2 font-semibold text-gray-300">No exercises added yet for {currentDay.dayName}</p>
                  <p className="mt-1 text-xs text-gray-500">
                    Browse our library of ~1,324 movements and add sets and repetitions.
                  </p>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="btn mt-4 min-h-9 text-xs"
                  >
                    + Add First Exercise
                  </button>
                </div>
              ) : (
                <div className="mt-4 space-y-3">
                  {currentDay.exercises.map((ex, idx) => (
                    <div
                      key={ex.id || idx}
                      className="rounded-xl border border-white/10 bg-white/[0.03] p-3 sm:p-4 transition hover:border-white/20"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 pb-2.5">
                        <div className="flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-white/10 text-xs font-bold text-cyan-200">
                            {idx + 1}
                          </span>
                          <span className="font-semibold text-sm capitalize text-white">{ex.name}</span>
                          {ex.exerciseId && (
                            <span className="text-[10px] text-gray-500">#{ex.exerciseId}</span>
                          )}
                        </div>

                        {/* Move & Action Controls */}
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveExercise(idx, -1)}
                            className="rounded p-1 text-gray-400 hover:bg-white/10 hover:text-white disabled:opacity-30"
                            title="Move Up"
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            disabled={idx === currentDay.exercises.length - 1}
                            onClick={() => handleMoveExercise(idx, 1)}
                            className="rounded p-1 text-gray-400 hover:bg-white/10 hover:text-white disabled:opacity-30"
                            title="Move Down"
                          >
                            ▼
                          </button>
                          <button
                            type="button"
                            onClick={() => { setReplacingIndex(idx); setPickerOpen(true) }}
                            className="rounded px-2 py-0.5 text-xs text-cyan-200 hover:bg-white/10"
                            title="Replace with another exercise"
                          >
                            Replace
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveExercise(idx)}
                            className="rounded p-1 text-red-400 hover:bg-red-400/10"
                            title="Remove Exercise"
                          >
                            ✕
                          </button>
                        </div>
                      </div>

                      {/* Exercise Parameters Inputs */}
                      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <div>
                          <label className="text-[11px] text-gray-400">Sets</label>
                          <input
                            type="number"
                            min="1"
                            max="30"
                            className="input mt-1 min-h-8 text-xs"
                            value={ex.sets}
                            onChange={(e) => handleExerciseFieldChange(idx, 'sets', Number(e.target.value))}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-gray-400">Reps</label>
                          <input
                            type="text"
                            className="input mt-1 min-h-8 text-xs"
                            value={ex.reps}
                            onChange={(e) => handleExerciseFieldChange(idx, 'reps', e.target.value)}
                            placeholder="e.g. 8-10 or 12"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-gray-400">Rest (sec)</label>
                          <input
                            type="number"
                            min="0"
                            max="600"
                            step="15"
                            className="input mt-1 min-h-8 text-xs"
                            value={ex.restSeconds}
                            onChange={(e) => handleExerciseFieldChange(idx, 'restSeconds', Number(e.target.value))}
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-gray-400">Exercise Notes</label>
                          <input
                            type="text"
                            className="input mt-1 min-h-8 text-xs"
                            value={ex.notes || ''}
                            onChange={(e) => handleExerciseFieldChange(idx, 'notes', e.target.value)}
                            placeholder="e.g. Slow eccentric"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      ) : (
        /* ------------------------------------------------------------------- */
        /* PLAN LISTING VIEW                                                   */
        /* ------------------------------------------------------------------- */
        <section aria-label="Personal workout plans list" className="space-y-4">
          {loading ? (
            <div className="py-12 text-center text-sm text-gray-400">Loading workout plans…</div>
          ) : filteredPlans.length === 0 ? (
            <div className="system-panel rounded-2xl p-10 text-center">
              <span className="text-4xl">📋</span>
              <h3 className="mt-3 text-lg font-bold text-white">
                {showArchived ? 'No archived plans.' : 'No workout plans created yet.'}
              </h3>
              <p className="mt-1 text-xs text-gray-400">
                {showArchived
                  ? 'Archived plans will appear here.'
                  : 'Create your own personalized workout plan or get started with a pre-configured template.'}
              </p>
              {!showArchived && (
                <div className="mt-5 flex justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setShowTemplatesModal(true)}
                    className="btn-ghost min-h-10 text-xs"
                  >
                    ★ Explore Templates
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateNewPlan}
                    className="btn min-h-10 text-xs"
                  >
                    + Create from Scratch
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {filteredPlans.map((plan) => {
                const trainingDays = (plan.weeklyStructure || []).filter((d) => !d.isRestDay)
                const totalExercises = (plan.weeklyStructure || []).reduce(
                  (acc, day) => acc + (day.exercises?.length || 0),
                  0
                )

                return (
                  <article
                    key={plan.id}
                    className={`system-panel flex flex-col justify-between rounded-2xl p-5 transition hover:border-white/20 ${
                      plan.isActive ? 'border-cyan-300/40 bg-cyan-900/[0.08]' : ''
                    }`}
                  >
                    <div>
                      {/* Top Badges */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          {plan.isActive && (
                            <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                              Active Plan
                            </span>
                          )}
                          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-gray-300">
                            {plan.difficulty}
                          </span>
                        </div>
                        <span className="text-[10px] text-gray-500 capitalize">
                          {plan.objective?.replace('_', ' ')}
                        </span>
                      </div>

                      {/* Title & Description */}
                      <h3 className="mt-3 text-lg font-bold text-white">{plan.name}</h3>
                      <p className="mt-1 text-xs text-gray-400 line-clamp-2 leading-relaxed">
                        {plan.description || 'No description provided.'}
                      </p>

                      {/* Day summary chips */}
                      <div className="mt-4 flex flex-wrap gap-1.5">
                        {(plan.weeklyStructure || []).map((day) => (
                          <span
                            key={day.dayName}
                            className={`rounded px-1.5 py-0.5 text-[10px] ${
                              day.isRestDay ? 'bg-white/5 text-gray-500' : 'bg-cyan-500/10 text-cyan-200'
                            }`}
                            title={day.isRestDay ? 'Rest' : `${day.exercises?.length || 0} exercises`}
                          >
                            {day.dayName.slice(0, 2)}
                          </span>
                        ))}
                      </div>

                      <div className="mt-3 flex items-center justify-between text-xs text-gray-400 border-t border-white/5 pt-2.5">
                        <span>{trainingDays.length} training days / wk</span>
                        <span>{totalExercises} total movements</span>
                      </div>
                    </div>

                    {/* Card Actions */}
                    <div className="mt-5 space-y-2 border-t border-white/10 pt-3">
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => { setActivePlan(plan); setIsEditing(true); setSelectedDayIndex(0) }}
                          className="btn min-h-8 flex-1 text-xs"
                        >
                          Edit Plan
                        </button>
                        <button
                          type="button"
                          onClick={() => { setTargetPlanForSchedule(plan); setShowScheduleModal(true) }}
                          className="btn-ghost min-h-8 text-xs text-cyan-200"
                          title="Schedule this plan to calendar"
                        >
                          📅 Schedule
                        </button>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-gray-400 pt-1">
                        {!plan.isActive && !plan.isArchived && (
                          <button
                            type="button"
                            onClick={() => handleToggleActive(plan)}
                            className="text-cyan-300 hover:underline"
                          >
                            Set Active
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDuplicate(plan)}
                          className="hover:text-white"
                        >
                          Duplicate
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleArchive(plan)}
                          className="hover:text-white"
                        >
                          {plan.isArchived ? 'Unarchive' : 'Archive'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPlanToDelete(plan)}
                          className="text-red-400 hover:text-red-300"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
