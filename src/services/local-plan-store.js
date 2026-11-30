import { requireSupabase } from './supabase'
import { PLAN_TEMPLATES } from './plan-templates'

const DB_NAME = 'vital_fitness_local_v1'
const DB_VERSION = 2

let dbInstance = null
const syncListeners = new Set()

export function subscribeSyncStatus(listener) {
  syncListeners.add(listener)
  return () => syncListeners.delete(listener)
}

function notifySyncStatus(status, details = {}) {
  for (const listener of syncListeners) {
    try {
      listener({ status, timestamp: new Date().toISOString(), ...details })
    } catch (err) {
      console.warn('Sync listener error:', err)
    }
  }
}

/**
 * Open or upgrade IndexedDB
 */
function openDB() {
  if (dbInstance) return Promise.resolve(dbInstance)

  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB is not supported in this environment.'))
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION)

    request.onupgradeneeded = (event) => {
      const db = event.target.result

      // Store for personal workout plans
      if (!db.objectStoreNames.contains('plans')) {
        const plansStore = db.createObjectStore('plans', { keyPath: 'id' })
        plansStore.createIndex('userId', 'userId', { unique: false })
        plansStore.createIndex('isActive', 'isActive', { unique: false })
        plansStore.createIndex('isArchived', 'isArchived', { unique: false })
        plansStore.createIndex('updatedAt', 'updatedAt', { unique: false })
      }

      // Store for scheduled workouts
      if (!db.objectStoreNames.contains('schedules')) {
        const schedulesStore = db.createObjectStore('schedules', { keyPath: 'id' })
        schedulesStore.createIndex('userId', 'userId', { unique: false })
        schedulesStore.createIndex('date', 'date', { unique: false })
        schedulesStore.createIndex('planId', 'planId', { unique: false })
        schedulesStore.createIndex('status', 'status', { unique: false })
      }

      // Store for sync queue
      if (!db.objectStoreNames.contains('syncQueue')) {
        const queueStore = db.createObjectStore('syncQueue', { keyPath: 'queueId', autoIncrement: true })
        queueStore.createIndex('userId', 'userId', { unique: false })
        queueStore.createIndex('status', 'status', { unique: false })
      }

      // Store for personal fitness goals
      if (!db.objectStoreNames.contains('goals')) {
        const goalsStore = db.createObjectStore('goals', { keyPath: 'id' })
        goalsStore.createIndex('userId', 'userId', { unique: false })
        goalsStore.createIndex('metric', 'metric', { unique: false })
        goalsStore.createIndex('isArchived', 'isArchived', { unique: false })
      }
    }

    request.onsuccess = (event) => {
      dbInstance = event.target.result
      resolve(dbInstance)
    }

    request.onerror = (event) => {
      reject(event.target.error || new Error('Failed to open local database'))
    }
  })
}

/**
 * Generic IndexedDB helper for transactions
 */
async function tx(storeName, mode, callback) {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode)
    const store = transaction.objectStore(storeName)
    let result = null

    try {
      result = callback(store, transaction)
    } catch (err) {
      reject(err)
      return
    }

    transaction.oncomplete = () => resolve(result)
    transaction.onerror = (e) => reject(e.target.error)
    transaction.onabort = (e) => reject(e.target.error)
  })
}

// ---------------------------------------------------------------------------
// PLAN OPERATIONS
// ---------------------------------------------------------------------------

export async function getLocalPlans(userId = 'guest') {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('plans', 'readonly')
    const store = transaction.objectStore('plans')
    const index = store.index('userId')
    const request = index.getAll(userId)

    request.onsuccess = () => {
      const items = request.result || []
      // Sort: active first, then newest updated
      items.sort((a, b) => {
        if (a.isActive && !b.isActive) return -1
        if (!a.isActive && b.isActive) return 1
        return new Date(b.updatedAt || b.clientUpdatedAt || 0) - new Date(a.updatedAt || a.clientUpdatedAt || 0)
      })
      resolve(items)
    }
    request.onerror = (e) => reject(e.target.error)
  })
}

export async function getLocalPlanById(planId) {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('plans', 'readonly')
    const store = transaction.objectStore('plans')
    const request = store.get(planId)
    request.onsuccess = () => resolve(request.result || null)
    request.onerror = (e) => reject(e.target.error)
  })
}

export async function saveLocalPlan(plan, userId = 'guest') {
  const now = new Date().toISOString()
  const planId = plan.id || crypto.randomUUID()

  // Read existing to check version and active state
  const existing = await getLocalPlanById(planId).catch(() => null)
  const currentVersion = (existing?.version || 0) + 1

  const record = {
    ...plan,
    id: planId,
    userId,
    name: (plan.name || 'Untitled Plan').trim(),
    description: (plan.description || '').trim(),
    objective: plan.objective || 'general_fitness',
    difficulty: plan.difficulty || 'Intermediate',
    startDate: plan.startDate || null,
    endDate: plan.endDate || null,
    isActive: Boolean(plan.isActive),
    isArchived: Boolean(plan.isArchived),
    weeklyStructure: plan.weeklyStructure || createDefaultWeek(),
    version: currentVersion,
    clientUpdatedAt: now,
    updatedAt: now,
    createdAt: existing?.createdAt || now,
    syncStatus: 'pending_sync', // 'saved_locally' | 'pending_sync' | 'synced' | 'sync_failed'
  }

  // Save to IndexedDB
  await tx('plans', 'readwrite', (store) => {
    store.put(record)
  })

  // Enqueue for cloud synchronization
  await queueMutation({
    userId,
    entity: 'plan',
    operation: 'upsert',
    entityId: planId,
    data: record,
    timestamp: now,
  })

  notifySyncStatus('saved_locally', { planId, name: record.name })

  // Trigger sync in background if online and not a guest
  if (typeof navigator !== 'undefined' && navigator.onLine && userId !== 'guest') {
    syncPendingQueue(userId).catch((err) => console.warn('Background sync failed:', err))
  }

  return record
}

export async function duplicateLocalPlan(planId, userId = 'guest', customName = null) {
  const source = await getLocalPlanById(planId)
  if (!source) throw new Error('Source plan not found.')

  const clone = {
    ...source,
    id: crypto.randomUUID(),
    name: customName || `${source.name} (Copy)`,
    isActive: false,
    isArchived: false,
    version: 1,
    weeklyStructure: (source.weeklyStructure || []).map((day) => ({
      ...day,
      exercises: (day.exercises || []).map((ex) => ({
        ...ex,
        id: crypto.randomUUID(),
      })),
    })),
  }

  return saveLocalPlan(clone, userId)
}

export async function deleteLocalPlan(planId, userId = 'guest') {
  await tx('plans', 'readwrite', (store) => {
    store.delete(planId)
  })

  await queueMutation({
    userId,
    entity: 'plan',
    operation: 'delete',
    entityId: planId,
    data: { id: planId },
    timestamp: new Date().toISOString(),
  })

  notifySyncStatus('saved_locally', { planId, deleted: true })

  if (typeof navigator !== 'undefined' && navigator.onLine && userId !== 'guest') {
    syncPendingQueue(userId).catch((err) => console.warn('Background sync failed:', err))
  }
}

export async function setActiveLocalPlan(planId, userId = 'guest') {
  const plans = await getLocalPlans(userId)
  for (const plan of plans) {
    const isTarget = plan.id === planId
    if (plan.isActive !== isTarget) {
      plan.isActive = isTarget
      await tx('plans', 'readwrite', (store) => {
        store.put(plan)
      })
      await queueMutation({
        userId,
        entity: 'plan',
        operation: 'upsert',
        entityId: plan.id,
        data: plan,
        timestamp: new Date().toISOString(),
      })
    }
  }

  notifySyncStatus('saved_locally', { activePlanId: planId })

  if (typeof navigator !== 'undefined' && navigator.onLine && userId !== 'guest') {
    syncPendingQueue(userId).catch((err) => console.warn('Background sync failed:', err))
  }
}

export async function archiveLocalPlan(planId, isArchived, userId = 'guest') {
  const plan = await getLocalPlanById(planId)
  if (!plan) throw new Error('Plan not found')
  plan.isArchived = isArchived
  if (isArchived) plan.isActive = false
  return saveLocalPlan(plan, userId)
}

// ---------------------------------------------------------------------------
// SCHEDULED WORKOUT OPERATIONS
// ---------------------------------------------------------------------------

export async function getLocalSchedules(userId = 'guest', startDate = null, endDate = null) {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('schedules', 'readonly')
    const store = transaction.objectStore('schedules')
    const index = store.index('userId')
    const request = index.getAll(userId)

    request.onsuccess = () => {
      let items = request.result || []
      if (startDate) items = items.filter((item) => item.date >= startDate)
      if (endDate) items = items.filter((item) => item.date <= endDate)
      items.sort((a, b) => a.date.localeCompare(b.date))
      resolve(items)
    }
    request.onerror = (e) => reject(e.target.error)
  })
}

export async function saveLocalSchedule(schedule, userId = 'guest') {
  const now = new Date().toISOString()
  const scheduleId = schedule.id || crypto.randomUUID()

  const record = {
    ...schedule,
    id: scheduleId,
    userId,
    date: schedule.date, // 'YYYY-MM-DD'
    title: (schedule.title || 'Scheduled Workout').trim(),
    status: schedule.status || 'SCHEDULED', // 'SCHEDULED' | 'COMPLETED' | 'SKIPPED'
    dayName: schedule.dayName || '',
    isRestDay: Boolean(schedule.isRestDay),
    exercises: schedule.exercises || [],
    notes: schedule.notes || '',
    completedWorkoutId: schedule.completedWorkoutId || null,
    planId: schedule.planId || null,
    updatedAt: now,
    createdAt: schedule.createdAt || now,
    syncStatus: 'pending_sync',
  }

  await tx('schedules', 'readwrite', (store) => {
    store.put(record)
  })

  await queueMutation({
    userId,
    entity: 'schedule',
    operation: 'upsert',
    entityId: scheduleId,
    data: record,
    timestamp: now,
  })

  notifySyncStatus('saved_locally', { scheduleId, date: record.date })

  if (typeof navigator !== 'undefined' && navigator.onLine && userId !== 'guest') {
    syncPendingQueue(userId).catch((err) => console.warn('Background sync failed:', err))
  }

  return record
}

export async function deleteLocalSchedule(scheduleId, userId = 'guest') {
  await tx('schedules', 'readwrite', (store) => {
    store.delete(scheduleId)
  })

  await queueMutation({
    userId,
    entity: 'schedule',
    operation: 'delete',
    entityId: scheduleId,
    data: { id: scheduleId },
    timestamp: new Date().toISOString(),
  })

  notifySyncStatus('saved_locally', { scheduleId, deleted: true })

  if (typeof navigator !== 'undefined' && navigator.onLine && userId !== 'guest') {
    syncPendingQueue(userId).catch((err) => console.warn('Background sync failed:', err))
  }
}

/**
 * Propagate a plan to future scheduled calendar workouts.
 * STRICT CRITERIA:
 * - Only modifies future dates (>= fromDate).
 * - NEVER overwrites or touches COMPLETED or SKIPPED workouts!
 */
export async function propagatePlanToFutureSchedules(plan, userId = 'guest', fromDate = new Date().toISOString().slice(0, 10), weeksCount = 4) {
  if (!plan?.weeklyStructure?.length) return []

  const existingSchedules = await getLocalSchedules(userId, fromDate)
  const existingByDate = new Map(existingSchedules.map((s) => [s.date, s]))

  const startDate = new Date(`${fromDate}T00:00:00`)
  const generated = []

  // Generate days for the requested number of weeks
  const totalDays = weeksCount * 7
  for (let i = 0; i < totalDays; i++) {
    const curDate = new Date(startDate)
    curDate.setDate(curDate.getDate() + i)
    const dateStr = curDate.toISOString().slice(0, 10)

    // Monday is index 0 in our weeklyStructure (0=Mon, 1=Tue... 6=Sun)
    // JS getDay(): 0=Sun, 1=Mon, ..., 6=Sat
    const jsDay = curDate.getDay()
    const weekIndex = (jsDay + 6) % 7 // maps 1(Mon)->0, ..., 0(Sun)->6

    const planDay = plan.weeklyStructure[weekIndex] || {
      dayName: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][weekIndex],
      isRestDay: true,
      exercises: [],
    }

    const existing = existingByDate.get(dateStr)

    // IMPORTANT: If already COMPLETED or SKIPPED, do NOT touch!
    if (existing && existing.status !== 'SCHEDULED') {
      continue
    }

    const scheduleItem = {
      id: existing ? existing.id : crypto.randomUUID(),
      userId,
      planId: plan.id,
      date: dateStr,
      title: planDay.isRestDay ? `Rest Day (${planDay.dayName})` : `${plan.name} - ${planDay.dayName}`,
      dayName: planDay.dayName,
      isRestDay: planDay.isRestDay,
      exercises: planDay.exercises || [],
      notes: planDay.instructions || '',
      status: 'SCHEDULED',
      createdAt: existing?.createdAt || new Date().toISOString(),
    }

    await saveLocalSchedule(scheduleItem, userId)
    generated.push(scheduleItem)
  }

  return generated
}

// ---------------------------------------------------------------------------
// GOAL OPERATIONS (LOCAL-FIRST)
// ---------------------------------------------------------------------------

export async function getLocalGoals(userId = 'guest') {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('goals', 'readonly')
    const store = transaction.objectStore('goals')
    const index = store.index('userId')
    const request = index.getAll(userId)
    request.onsuccess = () => {
      const items = request.result || []
      items.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
      resolve(items)
    }
    request.onerror = (e) => reject(e.target.error)
  })
}

export async function saveLocalGoal(goal, userId = 'guest') {
  const now = new Date().toISOString()
  const goalId = goal.id || crypto.randomUUID()

  const record = {
    ...goal,
    id: goalId,
    userId,
    name: (goal.name || 'Fitness Goal').trim(),
    metric: goal.metric || 'workouts',
    targetValue: Number(goal.targetValue) || 1,
    currentValue: Number(goal.currentValue) || 0,
    unit: goal.unit || 'sessions',
    deadline: goal.deadline || null,
    completedAt: goal.completedAt || null,
    isArchived: Boolean(goal.isArchived),
    updatedAt: now,
    createdAt: goal.createdAt || now,
    syncStatus: 'pending_sync',
  }

  await tx('goals', 'readwrite', (store) => {
    store.put(record)
  })

  await queueMutation({
    userId,
    entity: 'goal',
    operation: 'upsert',
    entityId: goalId,
    data: record,
    timestamp: now,
  })

  notifySyncStatus('saved_locally', { goalId, name: record.name })

  if (typeof navigator !== 'undefined' && navigator.onLine && userId !== 'guest') {
    syncPendingQueue(userId).catch((err) => console.warn('Background sync failed:', err))
  }

  return record
}

export async function deleteLocalGoal(goalId, userId = 'guest') {
  await tx('goals', 'readwrite', (store) => {
    store.delete(goalId)
  })

  await queueMutation({
    userId,
    entity: 'goal',
    operation: 'delete',
    entityId: goalId,
    data: { id: goalId },
    timestamp: new Date().toISOString(),
  })

  notifySyncStatus('saved_locally', { goalId, deleted: true })

  if (typeof navigator !== 'undefined' && navigator.onLine && userId !== 'guest') {
    syncPendingQueue(userId).catch((err) => console.warn('Background sync failed:', err))
  }
}

// ---------------------------------------------------------------------------
// SYNC QUEUE & SUPABASE SYNCHRONIZATION
// ---------------------------------------------------------------------------

async function queueMutation(item) {
  return tx('syncQueue', 'readwrite', (store) => {
    store.add({
      ...item,
      status: 'pending',
    })
  })
}

export async function getPendingSyncQueue(userId = null) {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('syncQueue', 'readonly')
    const store = transaction.objectStore('syncQueue')
    const request = store.getAll()
    request.onsuccess = () => {
      let items = request.result || []
      if (userId) items = items.filter((item) => item.userId === userId)
      resolve(items)
    }
    request.onerror = (e) => reject(e.target.error)
  })
}

export async function clearSyncQueueItem(queueId) {
  return tx('syncQueue', 'readwrite', (store) => {
    store.delete(queueId)
  })
}

/**
 * Synchronize local offline changes to Supabase cloud.
 * Safely handles unmigrated tables, network disconnects, and conflict detection.
 */
export async function syncPendingQueue(userId) {
  if (!userId || userId === 'guest') return { synced: 0, failed: 0 }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    notifySyncStatus('pending_sync', { reason: 'offline' })
    return { synced: 0, failed: 0 }
  }

  let supabaseClient
  try {
    supabaseClient = requireSupabase()
  } catch {
    // Supabase not configured or available
    return { synced: 0, failed: 0 }
  }

  notifySyncStatus('syncing')

  const queue = await getPendingSyncQueue(userId)
  if (queue.length === 0) {
    // Attempt bidirectional pull from Supabase to refresh local cache
    await pullRemotePlans(userId, supabaseClient).catch((err) => console.warn('Pull failed:', err))
    notifySyncStatus('synced')
    return { synced: 0, failed: 0 }
  }

  let syncedCount = 0
  let failedCount = 0

  for (const item of queue) {
    try {
      if (item.entity === 'plan') {
        if (item.operation === 'upsert') {
          const payload = {
            id: item.data.id,
            user_id: userId,
            name: item.data.name,
            description: item.data.description || '',
            objective: item.data.objective || 'general_fitness',
            difficulty: item.data.difficulty || 'Intermediate',
            start_date: item.data.startDate || null,
            end_date: item.data.endDate || null,
            is_active: Boolean(item.data.isActive),
            is_archived: Boolean(item.data.isArchived),
            weekly_structure: item.data.weeklyStructure || [],
            version: item.data.version || 1,
            client_updated_at: item.data.clientUpdatedAt || new Date().toISOString(),
          }

          const { error } = await supabaseClient
            .from('personal_workout_plans')
            .upsert(payload, { onConflict: 'id' })

          if (error) throw error

          // Mark local plan as synced
          await updatePlanSyncStatus(item.data.id, 'synced')
        } else if (item.operation === 'delete') {
          const { error } = await supabaseClient
            .from('personal_workout_plans')
            .delete()
            .eq('id', item.entityId)
            .eq('user_id', userId)

          if (error && error.code !== 'PGRST116') throw error
        }
      } else if (item.entity === 'schedule') {
        if (item.operation === 'upsert') {
          const payload = {
            id: item.data.id,
            user_id: userId,
            plan_id: item.data.planId || null,
            date: item.data.date,
            title: item.data.title,
            status: item.data.status || 'SCHEDULED',
            day_name: item.data.dayName || '',
            is_rest_day: Boolean(item.data.isRestDay),
            exercises: item.data.exercises || [],
            notes: item.data.notes || '',
            completed_workout_id: item.data.completedWorkoutId || null,
          }

          const { error } = await supabaseClient
            .from('scheduled_workouts')
            .upsert(payload, { onConflict: 'id' })

          if (error) throw error

          await updateScheduleSyncStatus(item.data.id, 'synced')
        } else if (item.operation === 'delete') {
          const { error } = await supabaseClient
            .from('scheduled_workouts')
            .delete()
            .eq('id', item.entityId)
            .eq('user_id', userId)

          if (error && error.code !== 'PGRST116') throw error
        }
      } else if (item.entity === 'goal') {
        if (item.operation === 'upsert') {
          const payload = {
            id: item.data.id,
            user_id: userId,
            name: item.data.name,
            metric: item.data.metric,
            target_value: item.data.targetValue,
            current_value: item.data.currentValue || 0,
            unit: item.data.unit,
            deadline: item.data.deadline || null,
            completed_at: item.data.completedAt || null,
            is_archived: Boolean(item.data.isArchived),
          }

          const { error } = await supabaseClient
            .from('fitness_goals')
            .upsert(payload, { onConflict: 'id' })

          if (error) throw error
        } else if (item.operation === 'delete') {
          const { error } = await supabaseClient
            .from('fitness_goals')
            .delete()
            .eq('id', item.entityId)
            .eq('user_id', userId)

          if (error && error.code !== 'PGRST116') throw error
        }
      }

      await clearSyncQueueItem(item.queueId)
      syncedCount++
    } catch (itemErr) {
      console.warn(`Sync item failed (${item.entity}:${item.operation}):`, itemErr)
      failedCount++
      if (item.entity === 'plan') {
        await updatePlanSyncStatus(item.entityId, 'sync_failed')
      }
    }
  }

  // Also pull remote changes into IndexedDB
  await pullRemotePlans(userId, supabaseClient).catch(() => {})

  const finalStatus = failedCount > 0 ? 'sync_failed' : 'synced'
  notifySyncStatus(finalStatus, { syncedCount, failedCount })

  return { synced: syncedCount, failed: failedCount }
}

async function updatePlanSyncStatus(planId, syncStatus) {
  const plan = await getLocalPlanById(planId).catch(() => null)
  if (plan) {
    plan.syncStatus = syncStatus
    await tx('plans', 'readwrite', (store) => {
      store.put(plan)
    })
  }
}

async function updateScheduleSyncStatus(scheduleId, syncStatus) {
  const db = await openDB()
  return new Promise((resolve) => {
    const transaction = db.transaction('schedules', 'readwrite')
    const store = transaction.objectStore('schedules')
    const req = store.get(scheduleId)
    req.onsuccess = () => {
      const item = req.result
      if (item) {
        item.syncStatus = syncStatus
        store.put(item)
      }
      resolve()
    }
    req.onerror = () => resolve()
  })
}

/**
 * Pull cloud plans and merge with IndexedDB respecting local-first conflict protection.
 */
async function pullRemotePlans(userId, supabaseClient) {
  const { data, error } = await supabaseClient
    .from('personal_workout_plans')
    .select('*')
    .eq('user_id', userId)

  if (error || !data) return

  const localPlans = await getLocalPlans(userId)
  const localMap = new Map(localPlans.map((p) => [p.id, p]))
  const pendingQueue = await getPendingSyncQueue(userId)
  const pendingPlanIds = new Set(pendingQueue.filter((q) => q.entity === 'plan').map((q) => q.entityId))

  for (const row of data) {
    const local = localMap.get(row.id)

    // CONFLICT PROTECTION:
    // If local has pending uncommitted mutations, do NOT overwrite it!
    if (local && pendingPlanIds.has(row.id)) {
      continue
    }

    // Merge remote plan
    const remotePlan = {
      id: row.id,
      userId: row.user_id,
      name: row.name,
      description: row.description || '',
      objective: row.objective || 'general_fitness',
      difficulty: row.difficulty || 'Intermediate',
      startDate: row.start_date || null,
      endDate: row.end_date || null,
      isActive: Boolean(row.is_active),
      isArchived: Boolean(row.is_archived),
      weeklyStructure: row.weekly_structure || createDefaultWeek(),
      version: row.version || 1,
      clientUpdatedAt: row.client_updated_at || row.updated_at,
      updatedAt: row.updated_at,
      createdAt: row.created_at,
      syncStatus: 'synced',
    }

    await tx('plans', 'readwrite', (store) => {
      store.put(remotePlan)
    })
  }
}

/**
 * Ensure default starter templates exist if user has no plans yet.
 */
export async function seedStarterTemplatesIfEmpty(userId = 'guest') {
  const existing = await getLocalPlans(userId)
  if (existing.length === 0) {
    for (const tpl of PLAN_TEMPLATES) {
      await saveLocalPlan({
        ...tpl,
        id: crypto.randomUUID(),
        isActive: tpl.templateId === 'beginner-full-body',
        isArchived: false,
      }, userId)
    }
    return getLocalPlans(userId)
  }
  return existing
}

/**
 * Creates empty 7-day weekly structure
 */
export function createDefaultWeek() {
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  return days.map((dayName, dayIndex) => ({
    dayIndex,
    dayName,
    isRestDay: dayIndex === 1 || dayIndex === 3 || dayIndex === 6, // Tue, Thu, Sun rest by default
    instructions: dayIndex === 1 || dayIndex === 3 || dayIndex === 6 ? 'Rest and recovery.' : 'Standard workout.',
    exercises: [],
  }))
}

// Auto-sync listener on window reconnect
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    notifySyncStatus('online')
    // Attempt sync
    try {
      const stored = localStorage.getItem('sb-pmlwkwnyjazvddznhsrn-auth-token')
      if (stored) {
        const parsed = JSON.parse(stored)
        const uid = parsed?.user?.id
        if (uid) syncPendingQueue(uid)
      }
    } catch {
      // ignore
    }
  })

  window.addEventListener('offline', () => {
    notifySyncStatus('offline')
  })
}
