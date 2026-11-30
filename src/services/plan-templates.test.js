import { describe, expect, it } from 'vitest'
import { PLAN_TEMPLATES } from './plan-templates'

describe('Personal plan templates', () => {
  it('provides all 5 core workout templates', () => {
    const templateIds = PLAN_TEMPLATES.map((t) => t.templateId)
    expect(templateIds).toContain('beginner-full-body')
    expect(templateIds).toContain('5-day-gym-split')
    expect(templateIds).toContain('home-workout-plan')
    expect(templateIds).toContain('muscle-building-split')
    expect(templateIds).toContain('general-fitness-plan')
    expect(PLAN_TEMPLATES.length).toBe(5)
  })

  it('ensures each template has a complete 7-day weekly structure with valid exercises', () => {
    const expectedDays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

    for (const template of PLAN_TEMPLATES) {
      expect(template.name).toBeTruthy()
      expect(template.description).toBeTruthy()
      expect(template.difficulty).toMatch(/^(Beginner|Intermediate|Advanced)$/)
      expect(template.weeklyStructure).toHaveLength(7)

      template.weeklyStructure.forEach((day, index) => {
        expect(day.dayIndex).toBe(index)
        expect(day.dayName).toBe(expectedDays[index])
        expect(typeof day.isRestDay).toBe('boolean')

        if (!day.isRestDay) {
          expect(day.exercises.length).toBeGreaterThan(0)
          for (const ex of day.exercises) {
            expect(ex.id).toBeTruthy()
            expect(ex.name).toBeTruthy()
            expect(ex.sets).toBeGreaterThan(0)
            expect(ex.reps).toBeTruthy()
            expect(typeof ex.restSeconds).toBe('number')
          }
        }
      })
    }
  })
})
