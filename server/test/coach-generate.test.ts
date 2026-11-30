import { describe, expect, it } from 'vitest'
import { generateLocalPlan } from '../../api/coach/generate'

describe('AI Coach Local Generator & Fallback Engine', () => {
  it('generates a valid vegetarian muscle gain nutrition plan matching user request', () => {
    const result = generateLocalPlan('Create a vegetarian diet plan for muscle gain.')
    expect(result.intent).toBe('nutrition')
    expect(result.reply).toContain('vegetarian')
    expect(result.plan).toBeDefined()
    expect(result.plan?.title).toBe('Vegetarian Muscle Gain Plan')
    expect(result.plan?.dailyCalories).toBeGreaterThan(2000)
    expect(result.plan?.macros.protein).toBeGreaterThanOrEqual(140)
    expect(result.plan?.meals.length).toBeGreaterThanOrEqual(3)
    expect(result.plan?.meals[0].foods.length).toBeGreaterThanOrEqual(1)
  })

  it('generates a valid workout plan when training is requested', () => {
    const result = generateLocalPlan('Build a 3-day workout routine for strength and hypertrophy')
    expect(result.intent).toBe('workout')
    expect(result.plan).toBeDefined()
    expect(result.plan?.difficulty).toBe('Intermediate')
    expect(result.plan?.trainingDays.length).toBe(3)
    expect(result.plan?.trainingDays[0].exercises.length).toBeGreaterThanOrEqual(2)
    const firstEx = result.plan?.trainingDays[0].exercises[0]
    expect(firstEx?.name).toBe('Barbell Bench Press')
    expect(firstEx?.sets).toBe(4)
  })

  it('generates a specialized dumbbell-only workout when modified for dumbbells', () => {
    const result = generateLocalPlan('Modify my workout because I only have dumbbells.')
    expect(result.intent).toBe('workout')
    expect(result.reply.toLowerCase()).toContain('dumbbell')
    expect(result.plan).toBeDefined()
    expect(result.plan?.title).toContain('Dumbbell')
    expect(result.plan?.trainingDays.length).toBeGreaterThanOrEqual(3)
    const firstDayEx = result.plan?.trainingDays[0].exercises || []
    expect(firstDayEx.some((ex) => ex.name.toLowerCase().includes('dumbbell'))).toBe(true)
  })

  it('handles general fitness questions gracefully with informative guidance', () => {
    const result = generateLocalPlan('Hello! How can you help me stay consistent?')
    expect(result.intent).toBe('general')
    expect(result.plan).toBeNull()
    expect(result.reply).toContain('Vital Coach')
  })
})
