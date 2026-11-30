import { beforeEach, describe, expect, it, vi } from 'vitest'

// Lightweight in-memory IndexedDB mock for Vitest
function createMockIndexedDB() {
  const stores = new Map()

  function getStore(name) {
    if (!stores.has(name)) stores.set(name, new Map())
    return stores.get(name)
  }

  return {
    open() {
      const req = {
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        result: {
          objectStoreNames: {
            contains: (storeName) => stores.has(storeName),
          },
          createObjectStore: (storeName) => {
            getStore(storeName)
            return {
              createIndex: () => {},
            }
          },
          transaction: () => {
            const tx = {
              oncomplete: null,
              onerror: null,
              onabort: null,
              objectStore: (storeName) => {
                const s = getStore(storeName)
                return {
                  get: (key) => {
                    const r = { result: s.get(key), onsuccess: null }
                    setTimeout(() => r.onsuccess && r.onsuccess({ target: r }), 0)
                    return r
                  },
                  getAll: (indexVal) => {
                    const all = Array.from(s.values())
                    const filtered = indexVal !== undefined
                      ? all.filter((item) => item.userId === indexVal)
                      : all
                    const r = { result: filtered, onsuccess: null }
                    setTimeout(() => r.onsuccess && r.onsuccess({ target: r }), 0)
                    return r
                  },
                  put: (val) => {
                    s.set(val.id, val)
                  },
                  add: (val) => {
                    const id = val.queueId || Math.random()
                    s.set(id, { ...val, queueId: id })
                  },
                  delete: (key) => {
                    s.delete(key)
                  },
                  index: () => ({
                    getAll: (indexVal) => {
                      const all = Array.from(s.values())
                      const filtered = indexVal !== undefined
                        ? all.filter((item) => item.userId === indexVal)
                        : all
                      const r = { result: filtered, onsuccess: null }
                      setTimeout(() => r.onsuccess && r.onsuccess({ target: r }), 0)
                      return r
                    },
                  }),
                }
              },
            }
            setTimeout(() => tx.oncomplete && tx.oncomplete(), 5)
            return tx
          },
        },
      }

      setTimeout(() => {
        if (req.onupgradeneeded) req.onupgradeneeded({ target: req })
        if (req.onsuccess) req.onsuccess({ target: req })
      }, 0)

      return req
    },
  }
}

globalThis.indexedDB = createMockIndexedDB()

describe('Local Plan Store (Local-First & Offline Engine)', () => {
  let storeModule

  beforeEach(async () => {
    globalThis.indexedDB = createMockIndexedDB()
    // Reset module
    vi.resetModules()
    storeModule = await import('./local-plan-store')
  })

  it('creates and retrieves a local personal workout plan', async () => {
    const plan = {
      name: 'Custom Hypertrophy 4-Day',
      objective: 'muscle_building',
      difficulty: 'Intermediate',
      weeklyStructure: storeModule.createDefaultWeek(),
    }

    const saved = await storeModule.saveLocalPlan(plan, 'user-123')
    expect(saved.id).toBeTruthy()
    expect(saved.name).toBe('Custom Hypertrophy 4-Day')
    expect(saved.version).toBe(1)
    expect(saved.syncStatus).toBe('pending_sync')

    const list = await storeModule.getLocalPlans('user-123')
    expect(list).toHaveLength(1)
    expect(list[0].id).toBe(saved.id)
  })

  it('updates plan details and bumps version without affecting other records', async () => {
    const saved = await storeModule.saveLocalPlan({
      name: 'Initial Name',
      weeklyStructure: storeModule.createDefaultWeek(),
    }, 'user-123')

    const updated = await storeModule.saveLocalPlan({
      ...saved,
      name: 'Updated Name Friday Edit',
    }, 'user-123')

    expect(updated.name).toBe('Updated Name Friday Edit')
    expect(updated.version).toBe(2)

    const fetched = await storeModule.getLocalPlanById(saved.id)
    expect(fetched.name).toBe('Updated Name Friday Edit')
  })

  it('duplicates a plan cleanly with a new unique identifier', async () => {
    const saved = await storeModule.saveLocalPlan({
      name: 'Upper Lower Split',
      weeklyStructure: storeModule.createDefaultWeek(),
    }, 'user-123')

    const copy = await storeModule.duplicateLocalPlan(saved.id, 'user-123')
    expect(copy.id).not.toBe(saved.id)
    expect(copy.name).toBe('Upper Lower Split (Copy)')
    expect(copy.version).toBe(1)

    const list = await storeModule.getLocalPlans('user-123')
    expect(list).toHaveLength(2)
  })

  it('deletes a plan from local storage and queues a remote deletion', async () => {
    const saved = await storeModule.saveLocalPlan({
      name: 'To Be Deleted',
      weeklyStructure: storeModule.createDefaultWeek(),
    }, 'user-123')

    await storeModule.deleteLocalPlan(saved.id, 'user-123')

    const list = await storeModule.getLocalPlans('user-123')
    expect(list.find((p) => p.id === saved.id)).toBeUndefined()

    const queue = await storeModule.getPendingSyncQueue('user-123')
    const deleteEvent = queue.find((q) => q.entityId === saved.id && q.operation === 'delete')
    expect(deleteEvent).toBeDefined()
  })

  it('manages active plan selection', async () => {
    const planA = await storeModule.saveLocalPlan({ name: 'Plan A', isActive: true }, 'user-123')
    const planB = await storeModule.saveLocalPlan({ name: 'Plan B', isActive: false }, 'user-123')

    await storeModule.setActiveLocalPlan(planB.id, 'user-123')

    const updatedA = await storeModule.getLocalPlanById(planA.id)
    const updatedB = await storeModule.getLocalPlanById(planB.id)

    expect(updatedA.isActive).toBe(false)
    expect(updatedB.isActive).toBe(true)
  })

  it('propagatePlanToFutureSchedules NEVER alters or overwrites completed or skipped workouts', async () => {
    const todayStr = '2026-11-30'
    const plan = {
      id: 'plan-xyz',
      name: '5-Day Push Pull',
      weeklyStructure: storeModule.createDefaultWeek(),
    }

    // Pre-create a COMPLETED workout on todayStr
    await storeModule.saveLocalSchedule({
      id: 'sched-completed-1',
      date: todayStr,
      title: 'Historical Workout Actually Done',
      status: 'COMPLETED',
      completedWorkoutId: 'workout-real-id-99',
      exercises: [{ name: 'Squat', sets: 5, reps: 5 }],
    }, 'user-123')

    // Propagate plan to calendar
    await storeModule.propagatePlanToFutureSchedules(plan, 'user-123', todayStr, 1)

    // Verify the completed workout was untouched
    const schedules = await storeModule.getLocalSchedules('user-123')
    const todaySched = schedules.find((s) => s.date === todayStr)

    expect(todaySched.id).toBe('sched-completed-1')
    expect(todaySched.status).toBe('COMPLETED')
    expect(todaySched.title).toBe('Historical Workout Actually Done')
    expect(todaySched.completedWorkoutId).toBe('workout-real-id-99')
  })

  it('stores and tracks personal fitness goals locally', async () => {
    const goal = await storeModule.saveLocalGoal({
      name: 'Reach 75 kg body weight',
      metric: 'weight',
      targetValue: 75,
      unit: 'kg',
      deadline: '2026-12-31',
    }, 'user-123')

    expect(goal.id).toBeTruthy()
    expect(goal.targetValue).toBe(75)

    const goals = await storeModule.getLocalGoals('user-123')
    expect(goals).toHaveLength(1)
    expect(goals[0].name).toBe('Reach 75 kg body weight')

    await storeModule.deleteLocalGoal(goal.id, 'user-123')
    const remaining = await storeModule.getLocalGoals('user-123')
    expect(remaining).toHaveLength(0)
  })
})
