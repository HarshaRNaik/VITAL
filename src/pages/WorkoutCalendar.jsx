import { useState, useEffect, useCallback, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/auth-context'
import { workouts as completedWorkoutsApi } from '../services/api'
import {
  getLocalSchedules,
  saveLocalSchedule,
  deleteLocalSchedule,
  getLocalPlans,
  subscribeSyncStatus,
} from '../services/local-plan-store'
import ExercisePickerModal from '../components/ExercisePickerModal'

const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export default function WorkoutCalendar() {
  const { user } = useAuth()
  const userId = user?.id || 'guest'

  // View state: 'month' | 'week'
  const [viewMode, setViewMode] = useState('month')
  const [currentDate, setCurrentDate] = useState(new Date())
  const [schedules, setSchedules] = useState([])
  const [completedList, setCompletedList] = useState([])
  const [personalPlans, setPersonalPlans] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [syncState, setSyncState] = useState('synced')

  // Selected date modal / details
  const [selectedDateStr, setSelectedDateStr] = useState(new Date().toISOString().slice(0, 10))
  const [showDayDetailModal, setShowDayDetailModal] = useState(false)

  // Modals for actions
  const [showAddModal, setShowAddModal] = useState(false)
  const [showCompleteModal, setShowCompleteModal] = useState(false)
  const [activeScheduleForComplete, setActiveScheduleForComplete] = useState(null)
  const [showRescheduleModal, setShowRescheduleModal] = useState(false)
  const [activeScheduleForReschedule, setActiveScheduleForReschedule] = useState(null)
  const [targetRescheduleDate, setTargetRescheduleDate] = useState('')

  // Completion Form State
  const [completionDuration, setCompletionDuration] = useState(45)
  const [completionNotes, setCompletionNotes] = useState('')
  const [completionSets, setCompletionSets] = useState([])

  // Add Ad-Hoc / Schedule from Plan State
  const [scheduleSource, setScheduleSource] = useState('plan') // 'plan' | 'custom'
  const [selectedPlanId, setSelectedPlanId] = useState('')
  const [selectedPlanDayIdx, setSelectedPlanDayIdx] = useState(0)
  const [customWorkoutTitle, setCustomWorkoutTitle] = useState('')
  const [customExercises, setCustomExercises] = useState([])
  const [isRestDaySchedule, setIsRestDaySchedule] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)

  // Listen to sync events
  useEffect(() => {
    return subscribeSyncStatus((ev) => setSyncState(ev.status))
  }, [])

  // Auto-clear success message
  useEffect(() => {
    if (success) {
      const t = setTimeout(() => setSuccess(''), 4000)
      return () => clearTimeout(t)
    }
  }, [success])

  // Load schedules, completed workouts, and plans
  const loadData = useCallback(async (showLoader = false) => {
    try {
      if (showLoader) setLoading(true)
      const [schedList, plansList, completed] = await Promise.all([
        getLocalSchedules(userId),
        getLocalPlans(userId),
        completedWorkoutsApi.list().catch(() => []),
      ])
      setSchedules(schedList)
      setPersonalPlans(plansList)
      setCompletedList(completed)
      if (plansList.length && !selectedPlanId) {
        setSelectedPlanId(plansList[0].id)
      }
    } catch (err) {
      console.error('Failed to load calendar data:', err)
      setError('Could not load calendar data. Local storage is active.')
    } finally {
      setLoading(false)
    }
  }, [userId, selectedPlanId])

  useEffect(() => {
    let ignore = false
    async function init() {
      try {
        const [schedList, plansList, completed] = await Promise.all([
          getLocalSchedules(userId),
          getLocalPlans(userId),
          completedWorkoutsApi.list().catch(() => []),
        ])
        if (!ignore) {
          setSchedules(schedList)
          setPersonalPlans(plansList)
          setCompletedList(completed)
          if (plansList.length && !selectedPlanId) {
            setSelectedPlanId(plansList[0].id)
          }
        }
      } catch (err) {
        if (!ignore) {
          console.error('Failed to load calendar data:', err)
          setError('Could not load calendar data. Local storage is active.')
        }
      } finally {
        if (!ignore) {
          setLoading(false)
        }
      }
    }
    init()
    return () => { ignore = true }
  }, [userId, selectedPlanId])

  // Calendar Math
  const year = currentDate.getFullYear()
  const month = currentDate.getMonth()

  // First day of current month
  const firstDayOfMonth = new Date(year, month, 1)
  // JS getDay(): 0 is Sunday. Convert to Monday=0: (day + 6) % 7
  const startDayOffset = (firstDayOfMonth.getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()

  // Generate Month Grid Dates
  const calendarCells = useMemo(() => {
    const cells = []
    // Previous month filler days
    const prevMonthDays = new Date(year, month, 0).getDate()
    for (let i = startDayOffset - 1; i >= 0; i--) {
      const d = prevMonthDays - i
      const dateStr = new Date(year, month - 1, d).toISOString().slice(0, 10)
      cells.push({ dayNumber: d, dateStr, isCurrentMonth: false })
    }
    // Current month days
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = new Date(year, month, d).toISOString().slice(0, 10)
      cells.push({ dayNumber: d, dateStr, isCurrentMonth: true })
    }
    // Next month filler to complete 35 or 42 grid cells
    const remaining = (7 - (cells.length % 7)) % 7
    for (let d = 1; d <= remaining; d++) {
      const dateStr = new Date(year, month + 1, d).toISOString().slice(0, 10)
      cells.push({ dayNumber: d, dateStr, isCurrentMonth: false })
    }
    return cells
  }, [year, month, startDayOffset, daysInMonth])

  // Generate Week Grid Dates (Mon-Sun around currentDate)
  const weekCells = useMemo(() => {
    const curr = new Date(currentDate)
    const day = (curr.getDay() + 6) % 7 // Monday=0
    curr.setDate(curr.getDate() - day)
    const cells = []
    for (let i = 0; i < 7; i++) {
      const d = new Date(curr)
      d.setDate(curr.getDate() + i)
      cells.push({
        dayName: DAYS_OF_WEEK[i],
        dayNumber: d.getDate(),
        dateStr: d.toISOString().slice(0, 10),
      })
    }
    return cells
  }, [currentDate])

  // Map schedules by date string
  const schedulesByDate = useMemo(() => {
    const map = new Map()
    for (const item of schedules) {
      if (!map.has(item.date)) map.set(item.date, [])
      map.get(item.date).push(item)
    }
    return map
  }, [schedules])

  // Map completed workouts by date
  const completedByDate = useMemo(() => {
    const map = new Map()
    for (const w of completedList) {
      if (!map.has(w.date)) map.set(w.date, [])
      map.get(w.date).push(w)
    }
    return map
  }, [completedList])

  // Navigation handlers
  function handlePrev() {
    if (viewMode === 'month') {
      setCurrentDate(new Date(year, month - 1, 1))
    } else {
      const d = new Date(currentDate)
      d.setDate(d.getDate() - 7)
      setCurrentDate(d)
    }
  }

  function handleNext() {
    if (viewMode === 'month') {
      setCurrentDate(new Date(year, month + 1, 1))
    } else {
      const d = new Date(currentDate)
      d.setDate(d.getDate() + 7)
      setCurrentDate(d)
    }
  }

  function handleToday() {
    setCurrentDate(new Date())
  }

  // Scheduling Operations
  async function handleAddWorkout() {
    let title = customWorkoutTitle.trim()
    let exercises = customExercises
    let isRest = isRestDaySchedule

    if (scheduleSource === 'plan') {
      const plan = personalPlans.find((p) => p.id === selectedPlanId)
      if (!plan) {
        setError('Please select a valid workout plan.')
        return
      }
      const day = plan.weeklyStructure[selectedPlanDayIdx] || { dayName: 'Day', exercises: [], isRestDay: false }
      title = `${plan.name} - ${day.dayName}`
      exercises = day.exercises || []
      isRest = day.isRestDay
    }

    if (!title && !isRest) {
      setError('Please provide a workout name.')
      return
    }

    try {
      const newSchedule = {
        userId,
        date: selectedDateStr,
        title: isRest ? 'Rest & Recovery Day' : title,
        status: 'SCHEDULED',
        isRestDay: isRest,
        exercises: isRest ? [] : exercises,
        planId: scheduleSource === 'plan' ? selectedPlanId : null,
      }

      await saveLocalSchedule(newSchedule, userId)
      setSuccess(`Scheduled for ${selectedDateStr}.`)
      setShowAddModal(false)
      setCustomWorkoutTitle('')
      setCustomExercises([])
      setIsRestDaySchedule(false)
      await loadData()
    } catch (err) {
      setError(err.message || 'Failed to schedule workout.')
    }
  }

  // Move / Reschedule
  async function handleRescheduleConfirm() {
    if (!activeScheduleForReschedule || !targetRescheduleDate) return
    try {
      const updated = {
        ...activeScheduleForReschedule,
        date: targetRescheduleDate,
      }
      await saveLocalSchedule(updated, userId)
      setSuccess(`Rescheduled to ${targetRescheduleDate}.`)
      setShowRescheduleModal(false)
      setActiveScheduleForReschedule(null)
      await loadData()
    } catch (err) {
      setError(err.message || 'Failed to reschedule.')
    }
  }

  // Skip workout
  async function handleSkipWorkout(schedule) {
    try {
      const updated = { ...schedule, status: 'SKIPPED' }
      await saveLocalSchedule(updated, userId)
      setSuccess('Workout marked as skipped.')
      await loadData()
    } catch (err) {
      setError(err.message || 'Failed to update.')
    }
  }

  // Remove scheduled workout
  async function handleDeleteSchedule(scheduleId) {
    try {
      await deleteLocalSchedule(scheduleId, userId)
      setSuccess('Scheduled workout removed.')
      await loadData()
    } catch (err) {
      setError(err.message || 'Failed to remove workout.')
    }
  }

  // Open Complete Workout Modal
  function handleOpenComplete(schedule) {
    setActiveScheduleForComplete(schedule)
    setCompletionDuration(45)
    setCompletionNotes(schedule.notes || '')

    // Pre-populate actual performed sets based on planned exercises
    const sets = []
    for (const ex of schedule.exercises || []) {
      const setCount = ex.sets || 3
      for (let s = 1; s <= setCount; s++) {
        sets.push({
          exerciseName: ex.name,
          exerciseId: ex.exerciseId || null,
          setNumber: s,
          reps: parseInt(ex.reps, 10) || 10,
          weightKg: 20,
          durationSeconds: ex.durationSeconds || null,
          restSeconds: ex.restSeconds || 60,
        })
      }
    }
    setCompletionSets(sets.length ? sets : [
      { exerciseName: schedule.title || 'General Exercise', setNumber: 1, reps: 10, weightKg: 0, durationSeconds: null, restSeconds: 60 },
    ])
    setShowCompleteModal(true)
  }

  // Complete Workout: Saves as official completed workout & updates schedule
  async function handleCompleteSubmit() {
    if (!activeScheduleForComplete) return

    try {
      // 1. Save to completed workouts (Supabase/API)
      const performedSets = completionSets.map((s, idx) => ({
        exerciseName: s.exerciseName || 'Exercise',
        exerciseId: s.exerciseId || null,
        exerciseSequence: idx + 1,
        setNumber: s.setNumber || 1,
        reps: s.durationSeconds ? null : (Number(s.reps) || 10),
        weightKg: Number(s.weightKg) || 0,
        durationSeconds: s.durationSeconds ? Number(s.durationSeconds) : null,
        restSeconds: Number(s.restSeconds) || 60,
      }))

      const completedRecord = await completedWorkoutsApi.add({
        type: 'Strength',
        name: activeScheduleForComplete.title || 'Personal Workout',
        duration: Number(completionDuration) || 45,
        date: activeScheduleForComplete.date,
        performedSets,
        customPlanId: activeScheduleForComplete.planId || null,
      }).catch((apiErr) => {
        console.warn('Completed workout API add returned with note:', apiErr)
        return { item: { id: crypto.randomUUID() } }
      })

      // 2. Mark local schedule record as COMPLETED and link ID
      const updatedSchedule = {
        ...activeScheduleForComplete,
        status: 'COMPLETED',
        completedWorkoutId: completedRecord?.item?.id || crypto.randomUUID(),
        notes: completionNotes,
      }
      await saveLocalSchedule(updatedSchedule, userId)

      setSuccess(`Completed "${activeScheduleForComplete.title}"! Saved to your workout history.`)
      setShowCompleteModal(false)
      setActiveScheduleForComplete(null)
      await loadData()
    } catch (err) {
      console.error('Failed to complete workout:', err)
      setError(err.message || 'Failed to complete workout.')
    }
  }

  // Selected date items
  const daySchedules = schedulesByDate.get(selectedDateStr) || []
  const dayCompleted = completedByDate.get(selectedDateStr) || []

  return (
    <div className="page-enter mx-auto max-w-6xl space-y-6 pb-12">
      {/* Exercise Picker Modal for Ad-Hoc */}
      <ExercisePickerModal
        isOpen={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onSelect={(ex) => setCustomExercises((prev) => [...prev, { ...ex, sets: 3, reps: '10', restSeconds: 60 }])}
        title="Add Exercise to Schedule"
      />

      {/* Reschedule Modal */}
      {showRescheduleModal && activeScheduleForReschedule && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#0a1120] p-6 text-white shadow-2xl">
            <h3 className="text-xl font-bold">Reschedule Workout</h3>
            <p className="mt-1 text-xs text-gray-400">
              Move "{activeScheduleForReschedule.title}" to a different date.
            </p>
            <div className="mt-4">
              <label className="text-xs text-gray-400">New Date</label>
              <input
                type="date"
                className="input mt-1 min-h-10 text-sm"
                value={targetRescheduleDate}
                onChange={(e) => setTargetRescheduleDate(e.target.value)}
              />
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" className="btn-ghost min-h-10 text-xs" onClick={() => setShowRescheduleModal(false)}>
                Cancel
              </button>
              <button type="button" className="btn min-h-10 text-xs" onClick={handleRescheduleConfirm}>
                Confirm Reschedule
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Completion Modal */}
      {showCompleteModal && activeScheduleForComplete && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-sm sm:p-6">
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-emerald-500/30 bg-[#0a1220] p-5 text-white shadow-2xl sm:p-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">Log Workout Completion</span>
                <h3 className="text-xl font-bold">{activeScheduleForComplete.title}</h3>
                <p className="text-xs text-gray-400">Date: {activeScheduleForComplete.date}</p>
              </div>
              <button type="button" onClick={() => setShowCompleteModal(false)} className="rounded p-2 text-gray-400 hover:text-white">
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-4 overflow-y-auto pr-1">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-400">Actual Duration (minutes)</label>
                  <input
                    type="number"
                    min="1"
                    max="300"
                    className="input mt-1 min-h-10 text-sm"
                    value={completionDuration}
                    onChange={(e) => setCompletionDuration(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="text-xs text-gray-400">Workout Notes / RPE</label>
                  <input
                    type="text"
                    className="input mt-1 min-h-10 text-sm"
                    value={completionNotes}
                    onChange={(e) => setCompletionNotes(e.target.value)}
                    placeholder="e.g. Great energy, felt strong on bench"
                  />
                </div>
              </div>

              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-cyan-200">Performed Sets & Weights</h4>
                <div className="mt-2 space-y-2">
                  {completionSets.map((set, sIdx) => (
                    <div key={sIdx} className="grid grid-cols-12 items-center gap-2 rounded-lg border border-white/5 bg-white/[0.02] p-2 text-xs">
                      <div className="col-span-5 truncate font-medium text-gray-200">
                        {set.exerciseName}
                      </div>
                      <div className="col-span-2">
                        <label className="text-[9px] text-gray-500 block">Set</label>
                        <span className="font-bold">{set.setNumber}</span>
                      </div>
                      <div className="col-span-2">
                        <label className="text-[9px] text-gray-500 block">Reps</label>
                        <input
                          type="number"
                          className="input min-h-7 p-1 text-center text-xs"
                          value={set.reps}
                          onChange={(e) => {
                            const copy = [...completionSets]
                            copy[sIdx].reps = Number(e.target.value)
                            setCompletionSets(copy)
                          }}
                        />
                      </div>
                      <div className="col-span-3">
                        <label className="text-[9px] text-gray-500 block">Weight (kg)</label>
                        <input
                          type="number"
                          step="0.5"
                          className="input min-h-7 p-1 text-center text-xs"
                          value={set.weightKg}
                          onChange={(e) => {
                            const copy = [...completionSets]
                            copy[sIdx].weightKg = Number(e.target.value)
                            setCompletionSets(copy)
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-3 border-t border-white/10 pt-4">
              <button type="button" className="btn-ghost min-h-10 text-xs" onClick={() => setShowCompleteModal(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn min-h-10 bg-emerald-600 hover:bg-emerald-500 text-xs font-bold"
                onClick={handleCompleteSubmit}
              >
                ✓ Save Completed Workout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Schedule Workout Modal */}
      {showAddModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-cyan-200/20 bg-[#0a1120] p-6 text-white shadow-2xl">
            <h3 className="text-xl font-bold">Schedule Workout</h3>
            <p className="mt-1 text-xs text-gray-400">Date: {selectedDateStr}</p>

            <div className="mt-4 flex gap-2 border-b border-white/10 pb-3">
              <button
                type="button"
                onClick={() => setScheduleSource('plan')}
                className={`btn-ghost min-h-9 flex-1 text-xs ${scheduleSource === 'plan' ? 'bg-white/10 font-bold' : ''}`}
              >
                From Personal Plan
              </button>
              <button
                type="button"
                onClick={() => setScheduleSource('custom')}
                className={`btn-ghost min-h-9 flex-1 text-xs ${scheduleSource === 'custom' ? 'bg-white/10 font-bold' : ''}`}
              >
                Custom / Ad-Hoc
              </button>
            </div>

            {scheduleSource === 'plan' ? (
              <div className="mt-4 space-y-3">
                {personalPlans.length === 0 ? (
                  <div className="rounded-xl border border-white/10 p-4 text-center text-xs text-gray-400">
                    No personal plans found. <Link to="/plans" className="text-cyan-300 underline">Create one first</Link>.
                  </div>
                ) : (
                  <>
                    <div>
                      <label className="text-xs text-gray-400">Select Plan</label>
                      <select
                        className="input mt-1 min-h-10 text-sm"
                        value={selectedPlanId}
                        onChange={(e) => { setSelectedPlanId(e.target.value); setSelectedPlanDayIdx(0) }}
                      >
                        {personalPlans.map((p) => (
                          <option key={p.id} value={p.id}>{p.name} ({p.difficulty})</option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-xs text-gray-400">Select Training Day</label>
                      <select
                        className="input mt-1 min-h-10 text-sm"
                        value={selectedPlanDayIdx}
                        onChange={(e) => setSelectedPlanDayIdx(Number(e.target.value))}
                      >
                        {(personalPlans.find((p) => p.id === selectedPlanId)?.weeklyStructure || []).map((day, idx) => (
                          <option key={day.dayName} value={idx}>
                            {day.dayName} {day.isRestDay ? '(Rest Day)' : `(${day.exercises?.length || 0} exercises)`}
                          </option>
                        ))}
                      </select>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                <div>
                  <label className="text-xs text-gray-400">Workout Name</label>
                  <input
                    type="text"
                    className="input mt-1 min-h-10 text-sm"
                    value={customWorkoutTitle}
                    onChange={(e) => setCustomWorkoutTitle(e.target.value)}
                    placeholder="e.g. Afternoon Cardio & Core"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="ad-hoc-rest"
                    checked={isRestDaySchedule}
                    onChange={(e) => setIsRestDaySchedule(e.target.checked)}
                    className="rounded text-cyan-400"
                  />
                  <label htmlFor="ad-hoc-rest" className="text-xs text-gray-300">Schedule as a dedicated Rest Day</label>
                </div>

                {!isRestDaySchedule && (
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-gray-400">Exercises ({customExercises.length})</span>
                      <button type="button" onClick={() => setPickerOpen(true)} className="btn-ghost min-h-7 px-2 text-xs">
                        + Pick Exercise
                      </button>
                    </div>
                    <div className="mt-2 max-h-32 space-y-1 overflow-y-auto">
                      {customExercises.map((ex, i) => (
                        <div key={i} className="flex justify-between rounded bg-white/5 p-1.5 text-xs">
                          <span className="capitalize">{ex.name}</span>
                          <span className="text-gray-400">{ex.sets} sets × {ex.reps} reps</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="mt-6 flex justify-end gap-3">
              <button type="button" className="btn-ghost min-h-10 text-xs" onClick={() => setShowAddModal(false)}>
                Cancel
              </button>
              <button type="button" className="btn min-h-10 text-xs" onClick={handleAddWorkout}>
                Schedule Workout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Day Details Drawer/Modal */}
      {showDayDetailModal && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-[#0a1120] p-6 text-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-xl font-bold">Workouts for {selectedDateStr}</h3>
                <p className="text-xs text-gray-400">
                  {daySchedules.length} scheduled · {dayCompleted.length} completed
                </p>
              </div>
              <button type="button" onClick={() => setShowDayDetailModal(false)} className="rounded p-2 text-gray-400 hover:text-white">
                ✕
              </button>
            </div>

            <div className="mt-4 max-h-[60vh] space-y-3 overflow-y-auto pr-1">
              {daySchedules.length === 0 && dayCompleted.length === 0 ? (
                <div className="py-8 text-center text-xs text-gray-400">
                  No sessions scheduled or logged on this day.
                </div>
              ) : (
                <>
                  {/* Scheduled sessions */}
                  {daySchedules.map((item) => (
                    <div
                      key={item.id}
                      className={`rounded-xl border p-3.5 text-xs transition ${
                        item.status === 'COMPLETED'
                          ? 'border-emerald-500/30 bg-emerald-950/20'
                          : item.status === 'SKIPPED'
                          ? 'border-white/10 bg-white/[0.02] opacity-60'
                          : 'border-cyan-300/30 bg-cyan-950/20'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-white">{item.title}</span>
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                            item.status === 'COMPLETED'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : item.status === 'SKIPPED'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-cyan-500/20 text-cyan-300'
                          }`}
                        >
                          {item.status}
                        </span>
                      </div>

                      {item.isRestDay ? (
                        <p className="mt-1 text-gray-400">Rest & Recovery scheduled.</p>
                      ) : (
                        <p className="mt-1 text-gray-400">
                          {item.exercises?.length || 0} exercises programmed
                        </p>
                      )}

                      {/* Controls */}
                      {item.status === 'SCHEDULED' && (
                        <div className="mt-3 flex flex-wrap gap-2 border-t border-white/10 pt-2">
                          <button
                            type="button"
                            onClick={() => { setShowDayDetailModal(false); handleOpenComplete(item) }}
                            className="btn min-h-8 px-3 text-[11px] bg-emerald-600 hover:bg-emerald-500"
                          >
                            ✓ Mark Completed
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setShowDayDetailModal(false)
                              setActiveScheduleForReschedule(item)
                              setTargetRescheduleDate(item.date)
                              setShowRescheduleModal(true)
                            }}
                            className="btn-ghost min-h-8 px-2 text-[11px]"
                          >
                            Reschedule
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSkipWorkout(item)}
                            className="btn-ghost min-h-8 px-2 text-[11px] text-amber-300"
                          >
                            Skip
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSchedule(item.id)}
                            className="btn-ghost min-h-8 px-2 text-[11px] text-red-400"
                          >
                            Delete
                          </button>
                        </div>
                      )}
                    </div>
                  ))}

                  {/* Historical completed workouts */}
                  {dayCompleted.map((comp) => (
                    <div key={comp.id} className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-emerald-200">✓ Logged: {comp.name}</span>
                        <span className="text-emerald-400 font-bold">{comp.duration} mins</span>
                      </div>
                      <p className="mt-1 text-gray-300">
                        {comp.performedSets?.length || 0} sets recorded · {comp.calories || 0} kcal burned
                      </p>
                    </div>
                  ))}
                </>
              )}
            </div>

            <div className="mt-5 flex justify-between border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={() => { setShowDayDetailModal(false); setShowAddModal(true) }}
                className="btn min-h-9 px-3 text-xs"
              >
                + Schedule Another Session
              </button>
              <button
                type="button"
                onClick={() => setShowDayDetailModal(false)}
                className="btn-ghost min-h-9 px-3 text-xs"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Calendar Header Banner */}
      <header className="hero-panel relative overflow-hidden p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-game text-xs text-xp">WORKOUT CALENDAR & SCHEDULING</p>
            <h1 className="mt-2 text-3xl font-extrabold sm:text-4xl">Your Training Schedule</h1>
            <p className="mt-2 max-w-2xl text-sm text-gray-300">
              Schedule, track, and complete workouts across weekly and monthly calendars. Plan modifications never overwrite historical records.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
                syncState === 'synced'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : syncState === 'pending_sync'
                  ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                  : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300'
              }`}
            >
              ● {syncState.replace('_', ' ')}
            </span>
            {loading && <span className="text-xs text-gray-400">Loading...</span>}
            <Link to="/plans" className="btn-ghost min-h-9 px-3 text-xs text-cyan-200 hover:text-white">
              📋 Manage Plans
            </Link>
            <button
              type="button"
              onClick={() => { setSelectedDateStr(new Date().toISOString().slice(0, 10)); setShowAddModal(true) }}
              className="btn min-h-9 px-3 text-xs"
            >
              + Schedule Workout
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

      {/* Calendar Navigation & Mode Switcher */}
      <div className="system-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        {/* Date Navigator */}
        <div className="flex items-center gap-2">
          <button type="button" onClick={handlePrev} className="btn-ghost min-h-9 px-3 text-xs" aria-label="Previous">
            ← Prev
          </button>
          <button type="button" onClick={handleToday} className="btn-ghost min-h-9 px-3 text-xs">
            Today
          </button>
          <button type="button" onClick={handleNext} className="btn-ghost min-h-9 px-3 text-xs" aria-label="Next">
            Next →
          </button>
          <h2 className="ml-2 font-bold text-base sm:text-lg text-white">
            {currentDate.toLocaleString('default', { month: 'long', year: 'numeric' })}
          </h2>
        </div>

        {/* View mode toggle */}
        <div className="flex rounded-lg border border-white/10 bg-white/[0.04] p-1">
          <button
            type="button"
            onClick={() => setViewMode('month')}
            className={`rounded-md px-3 py-1 text-xs transition ${
              viewMode === 'month' ? 'bg-cyan-500/20 font-bold text-cyan-200' : 'text-gray-400 hover:text-white'
            }`}
          >
            Monthly View
          </button>
          <button
            type="button"
            onClick={() => setViewMode('week')}
            className={`rounded-md px-3 py-1 text-xs transition ${
              viewMode === 'week' ? 'bg-cyan-500/20 font-bold text-cyan-200' : 'text-gray-400 hover:text-white'
            }`}
          >
            Weekly View
          </button>
        </div>
      </div>

      {/* ------------------------------------------------------------------- */}
      {/* MONTH VIEW                                                          */}
      {/* ------------------------------------------------------------------- */}
      {viewMode === 'month' ? (
        <div className="system-panel overflow-hidden rounded-2xl p-3 sm:p-5">
          {/* Day of Week Headers */}
          <div className="grid grid-cols-7 gap-1 border-b border-white/10 pb-2 text-center text-xs font-semibold text-gray-400">
            {DAYS_OF_WEEK.map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>

          {/* Month Cells Grid */}
          <div className="mt-2 grid grid-cols-7 gap-1 sm:gap-2">
            {calendarCells.map((cell, idx) => {
              const daySchedulesList = schedulesByDate.get(cell.dateStr) || []
              const dayCompletedList = completedByDate.get(cell.dateStr) || []
              const isToday = cell.dateStr === new Date().toISOString().slice(0, 10)

              return (
                <div
                  key={idx}
                  onClick={() => { setSelectedDateStr(cell.dateStr); setShowDayDetailModal(true) }}
                  className={`min-h-24 sm:min-h-28 cursor-pointer rounded-xl border p-1.5 sm:p-2 transition flex flex-col justify-between ${
                    cell.isCurrentMonth
                      ? 'border-white/10 bg-white/[0.02] hover:border-cyan-300/40 hover:bg-white/[0.05]'
                      : 'border-white/5 bg-black/20 opacity-40'
                  } ${isToday ? 'ring-1 ring-cyan-400 bg-cyan-950/20' : ''}`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`text-xs font-semibold ${isToday ? 'text-cyan-300 font-bold' : 'text-gray-300'}`}>
                      {cell.dayNumber}
                    </span>
                    {dayCompletedList.length > 0 && (
                      <span className="text-[10px] text-emerald-400 font-bold">✓</span>
                    )}
                  </div>

                  {/* Badges preview */}
                  <div className="mt-1 space-y-1 overflow-hidden">
                    {daySchedulesList.slice(0, 2).map((item) => (
                      <div
                        key={item.id}
                        className={`truncate rounded px-1 py-0.5 text-[9px] font-medium leading-tight ${
                          item.status === 'COMPLETED'
                            ? 'bg-emerald-500/20 text-emerald-200'
                            : item.status === 'SKIPPED'
                            ? 'bg-amber-500/20 text-amber-200'
                            : item.isRestDay
                            ? 'bg-white/10 text-gray-400'
                            : 'bg-cyan-500/20 text-cyan-200'
                        }`}
                        title={item.title}
                      >
                        {item.title}
                      </div>
                    ))}
                    {daySchedulesList.length > 2 && (
                      <span className="text-[8px] text-gray-500">+{daySchedulesList.length - 2} more</span>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        /* ------------------------------------------------------------------- */
        /* WEEK VIEW                                                           */
        /* ------------------------------------------------------------------- */
        <div className="grid gap-3 sm:grid-cols-7">
          {weekCells.map((cell) => {
            const daySchedulesList = schedulesByDate.get(cell.dateStr) || []
            const dayCompletedList = completedByDate.get(cell.dateStr) || []
            const isToday = cell.dateStr === new Date().toISOString().slice(0, 10)

            return (
              <div
                key={cell.dateStr}
                className={`system-panel flex flex-col justify-between rounded-xl p-3 sm:p-4 min-h-64 ${
                  isToday ? 'border-cyan-400 bg-cyan-950/20' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <div>
                      <span className="text-xs font-bold text-gray-400">{cell.dayName}</span>
                      <span className="ml-1 text-sm font-extrabold text-white">{cell.dayNumber}</span>
                    </div>
                    {isToday && <span className="rounded bg-cyan-500/20 px-1.5 py-0.2 text-[9px] text-cyan-300">Today</span>}
                  </div>

                  {/* Day Content */}
                  <div className="mt-3 space-y-2">
                    {daySchedulesList.length === 0 && dayCompletedList.length === 0 ? (
                      <p className="py-4 text-center text-[10px] text-gray-500">No workout</p>
                    ) : (
                      <>
                        {daySchedulesList.map((item) => (
                          <div
                            key={item.id}
                            className={`rounded-lg border p-2 text-[11px] ${
                              item.status === 'COMPLETED'
                                ? 'border-emerald-500/30 bg-emerald-950/20'
                                : item.status === 'SKIPPED'
                                ? 'border-white/10 bg-white/[0.02] opacity-60'
                                : 'border-cyan-300/30 bg-cyan-950/20'
                            }`}
                          >
                            <p className="font-semibold truncate text-white">{item.title}</p>
                            <span className="text-[9px] text-gray-400 capitalize">{item.status.toLowerCase()}</span>
                            {item.status === 'SCHEDULED' && (
                              <button
                                type="button"
                                onClick={() => handleOpenComplete(item)}
                                className="mt-1.5 block w-full rounded bg-emerald-600/80 hover:bg-emerald-600 py-1 text-center text-[10px] font-bold text-white"
                              >
                                ✓ Complete
                              </button>
                            )}
                          </div>
                        ))}

                        {dayCompletedList.map((comp) => (
                          <div key={comp.id} className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 p-2 text-[11px]">
                            <p className="font-semibold text-emerald-300">✓ {comp.name}</p>
                            <p className="text-[10px] text-gray-400">{comp.duration} mins logged</p>
                          </div>
                        ))}
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => { setSelectedDateStr(cell.dateStr); setShowAddModal(true) }}
                  className="mt-3 w-full rounded border border-white/10 py-1 text-[10px] text-gray-400 hover:border-white/20 hover:text-white"
                >
                  + Add
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
