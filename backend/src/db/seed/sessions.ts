/**
 * Starter GymCraft / YogaCraft sessions. They are general beginner routines and
 * are seeded as `isDemo` ("Sample") with no reviewer until a qualified
 * instructor reviews the steps, cues and modifications.
 */
export interface SeedSession {
  key: string;
  kind: 'gym' | 'yoga';
  title: string;
  summary: string;
  goal: string;
  level: 'beginner' | 'intermediate';
  durationMinutes: number;
  equipment: string[];
  focus: string[];
  prerequisites: string;
  steps: {
    title: string;
    instructions: string;
    durationSeconds?: number;
    sets?: number;
    reps?: number;
    restSeconds?: number;
    modification?: string;
  }[];
}

export const SEED_SESSIONS: SeedSession[] = [
  {
    key: 'home-strength-20',
    kind: 'gym',
    title: '20-minute beginner home strength',
    summary: 'A full-body bodyweight routine you can do in a small space with no equipment.',
    goal: 'Build basic strength and a repeatable routine',
    level: 'beginner',
    durationMinutes: 20,
    equipment: [],
    focus: ['full body', 'strength'],
    prerequisites: 'Able to stand up from a chair without using your hands. Stop if you feel pain.',
    steps: [
      { title: 'Warm-up: march and arm circles', instructions: 'March on the spot, swinging your arms. Add 10 forward and 10 backward arm circles.', durationSeconds: 180 },
      { title: 'Chair squats', instructions: 'Stand in front of a chair, feet hip-width. Sit back until you lightly touch the seat, then stand tall. Keep knees in line with toes.', sets: 3, reps: 10, restSeconds: 45, modification: 'Hold a table for balance, or sit fully between reps.' },
      { title: 'Wall or knee push-ups', instructions: 'Hands slightly wider than shoulders. Lower your chest with a straight body line, then push back.', sets: 3, reps: 8, restSeconds: 45, modification: 'Use a wall for an easier version; a kitchen counter is in between.' },
      { title: 'Glute bridges', instructions: 'Lie on your back, knees bent, feet flat. Press through heels to lift hips, squeeze, lower slowly.', sets: 3, reps: 12, restSeconds: 45 },
      { title: 'Bird dog', instructions: 'On hands and knees, extend the opposite arm and leg, hold for 2 seconds, return. Alternate sides.', sets: 2, reps: 8, restSeconds: 30, modification: 'Move only the leg, keeping both hands down.' },
      { title: 'Cool-down stretch', instructions: 'Gentle hamstring, chest and hip-flexor stretches, 30 seconds each side. Breathe slowly.', durationSeconds: 180 },
    ],
  },
  {
    key: 'gym-machines-intro',
    kind: 'gym',
    title: 'First gym session: machine basics',
    summary: 'Learn four common machines with light weights and controlled form.',
    goal: 'Become comfortable with gym equipment',
    level: 'beginner',
    durationMinutes: 35,
    equipment: ['leg press', 'lat pulldown', 'chest press', 'seated row'],
    focus: ['full body', 'technique'],
    prerequisites: 'Ask gym staff to help set seat heights the first time. Choose a weight you could lift about 15 times.',
    steps: [
      { title: 'Warm-up on a bike or treadmill', instructions: 'Easy pace where you can still talk comfortably.', durationSeconds: 300 },
      { title: 'Leg press', instructions: 'Feet shoulder-width on the plate. Lower until knees are about 90°, push back without locking the knees.', sets: 2, reps: 12, restSeconds: 60 },
      { title: 'Lat pulldown', instructions: 'Grip slightly wider than shoulders. Pull the bar to your upper chest, elbows down and back. Control the return.', sets: 2, reps: 12, restSeconds: 60 },
      { title: 'Chest press machine', instructions: 'Handles at mid-chest height. Press forward smoothly, keep shoulders down, return slowly.', sets: 2, reps: 12, restSeconds: 60 },
      { title: 'Seated cable row', instructions: 'Sit tall, pull handles toward your lower ribs, squeeze shoulder blades, return slowly.', sets: 2, reps: 12, restSeconds: 60 },
      { title: 'Cool-down walk and stretch', instructions: 'Walk easy for 3 minutes, then stretch legs, back and chest.', durationSeconds: 300 },
    ],
  },
  {
    key: 'core-10',
    kind: 'gym',
    title: '10-minute core basics',
    summary: 'Short, joint-friendly core work that fits into any day.',
    goal: 'Improve trunk stability',
    level: 'beginner',
    durationMinutes: 10,
    equipment: [],
    focus: ['core'],
    prerequisites: 'Use a mat or carpet. Skip any move that causes back pain.',
    steps: [
      { title: 'Dead bug', instructions: 'On your back, arms up, knees at 90°. Slowly lower the opposite arm and leg, keeping your lower back pressed down.', sets: 2, reps: 8, restSeconds: 30 },
      { title: 'Forearm plank', instructions: 'Elbows under shoulders, body in a straight line. Breathe steadily.', sets: 3, durationSeconds: 20, restSeconds: 30, modification: 'Drop to your knees.' },
      { title: 'Side plank (knees)', instructions: 'On one forearm with knees bent, lift hips into a straight line. Hold, then switch sides.', sets: 2, durationSeconds: 15, restSeconds: 20 },
      { title: 'Cat–cow', instructions: 'On hands and knees, slowly round and then gently arch your back with your breath.', durationSeconds: 60 },
    ],
  },
  {
    key: 'yoga-morning-15',
    kind: 'yoga',
    title: '15-minute gentle morning yoga',
    summary: 'Wake up the spine, hips and shoulders with slow, breath-led movement.',
    goal: 'Mobility and a calm start to the day',
    level: 'beginner',
    durationMinutes: 15,
    equipment: [],
    focus: ['mobility', 'breath'],
    prerequisites: 'A mat or soft floor. Move within a comfortable range; never force a stretch.',
    steps: [
      { title: 'Seated breathing', instructions: 'Sit comfortably. Breathe in for 4 counts, out for 6 counts.', durationSeconds: 120 },
      { title: 'Cat–cow (Marjaryasana–Bitilasana)', instructions: 'On hands and knees, arch on the in-breath, round on the out-breath.', durationSeconds: 90 },
      { title: "Child's pose (Balasana)", instructions: 'Knees apart, sit back toward your heels, arms forward, forehead down.', durationSeconds: 60, modification: 'Place a cushion under your hips or forehead.' },
      { title: 'Low lunge (Anjaneyasana)', instructions: 'Step one foot forward, back knee down, hips gently forward. Switch sides.', durationSeconds: 120, modification: 'Hands on blocks or a chair.' },
      { title: 'Mountain pose with side stretch (Tadasana)', instructions: 'Stand tall, arms overhead, lean gently to each side.', durationSeconds: 90 },
      { title: 'Supine twist', instructions: 'On your back, knees to one side, arms wide, look the other way. Switch sides.', durationSeconds: 120 },
      { title: 'Rest (Savasana)', instructions: 'Lie still with natural breathing.', durationSeconds: 120 },
    ],
  },
  {
    key: 'yoga-desk-10',
    kind: 'yoga',
    title: '10-minute desk-break yoga',
    summary: 'Chair-based stretches for the neck, shoulders and back during a work day.',
    goal: 'Relieve stiffness from sitting',
    level: 'beginner',
    durationMinutes: 10,
    equipment: ['chair'],
    focus: ['neck', 'shoulders', 'mobility'],
    prerequisites: 'A stable chair without wheels.',
    steps: [
      { title: 'Neck release', instructions: 'Slowly tilt your ear toward your shoulder, hold, switch. Then gently look down and up.', durationSeconds: 90 },
      { title: 'Shoulder rolls', instructions: 'Roll shoulders up, back and down, 10 times.', durationSeconds: 60 },
      { title: 'Seated cat–cow', instructions: 'Hands on knees, arch the chest forward on the in-breath, round on the out-breath.', durationSeconds: 90 },
      { title: 'Seated twist', instructions: 'Sit tall, turn your chest to one side holding the chair back. Switch sides.', durationSeconds: 90 },
      { title: 'Seated figure-four', instructions: 'Cross one ankle over the opposite knee, sit tall, lean slightly forward. Switch sides.', durationSeconds: 120 },
      { title: 'Eyes and breath', instructions: 'Close your eyes and take 6 slow breaths.', durationSeconds: 60 },
    ],
  },
  {
    key: 'yoga-wind-down-20',
    kind: 'yoga',
    title: '20-minute evening wind-down',
    summary: 'Slow floor-based stretches and breathing to relax before sleep.',
    goal: 'Relaxation and flexibility',
    level: 'beginner',
    durationMinutes: 20,
    equipment: [],
    focus: ['relaxation', 'flexibility'],
    prerequisites: 'Do this on an empty or light stomach.',
    steps: [
      { title: 'Easy seated breathing', instructions: 'Long, slow exhales.', durationSeconds: 180 },
      { title: 'Seated forward fold (Paschimottanasana)', instructions: 'Legs forward, hinge from the hips, bend knees as much as needed.', durationSeconds: 120 },
      { title: 'Butterfly (Baddha Konasana)', instructions: 'Soles of the feet together, knees relaxed out, sit tall.', durationSeconds: 120 },
      { title: 'Supported bridge', instructions: 'On your back, lift hips and place a cushion underneath. Rest there.', durationSeconds: 180 },
      { title: 'Legs up the wall (Viparita Karani)', instructions: 'Lie near a wall with legs resting up it.', durationSeconds: 240 },
      { title: 'Rest (Savasana)', instructions: 'Lie still, let the breath slow down.', durationSeconds: 300 },
    ],
  },
];
