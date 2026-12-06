/**
 * "40-Day Consistency Club" — a general wellness programme for adults.
 * Every day has one movement task (auto-completed by any saved activity that
 * meets the minutes) and one distinct habit, learning or reflection task.
 * Content owner: pending — a qualified fitness professional must review it before launch.
 */
export interface SeedTask {
  title: string;
  body: string;
  taskType: 'movement' | 'habit' | 'learn' | 'reflection' | 'food';
  targetMinutes?: number;
}

const move = (minutes: number, body: string): SeedTask => ({
  title: `Move for ${minutes} minutes`,
  body,
  taskType: 'movement',
  targetMinutes: minutes,
});

/** Index 0 is day 1. */
export const PROGRAM_DAYS: SeedTask[][] = [
  // ---------------------------------------------------------- Days 1–10: Foundation
  [move(10, 'Any movement counts: a brisk walk, the 10-minute core session, or yoga. Start easy.'),
    { title: 'Set your why', body: 'Write one sentence about why consistency matters to you. Keep it private or share it with the club.', taskType: 'reflection' }],
  [move(10, 'Repeat yesterday’s movement or try a different one. Notice how your body feels afterwards.'),
    { title: 'Drink a glass of water after waking', body: 'Log it in Track. Small anchors build routines.', taskType: 'habit' }],
  [move(10, 'Try a 10-minute walk after a meal.'),
    { title: 'Log one meal honestly', body: 'Record one meal in Foodcraft. No judgement — the goal is awareness, not perfection.', taskType: 'food' }],
  [move(10, 'Try the desk-break yoga session if you sit for long periods.'),
    { title: 'Pick your movement time', body: 'Choose a regular time slot for tomorrow and put it in your calendar.', taskType: 'habit' }],
  [move(10, 'Any activity. If you missed a day, simply continue — the programme day keeps moving.'),
    { title: 'Learn: what counts as moderate effort', body: 'Moderate effort means you can talk but not sing. Aim for that today.', taskType: 'learn' }],
  [move(10, 'Try the 20-minute home strength session at your own pace — stopping early still counts as practice.'),
    { title: 'Prepare tomorrow', body: 'Lay out shoes or a mat tonight so starting tomorrow is easy.', taskType: 'habit' }],
  [move(10, 'Gentle movement or yoga. Recovery is part of the plan.'),
    { title: 'Week 1 check-in', body: 'What helped you move this week? What got in the way? Share one tip with newer members.', taskType: 'reflection' }],
  [move(10, 'Walk, cycle, play a sport or follow a session.'),
    { title: 'Add a vegetable', body: 'Add one extra portion of vegetables to any meal today.', taskType: 'food' }],
  [move(10, 'Try moving at your chosen time slot.'),
    { title: 'Sleep wind-down', body: 'Put screens away 20 minutes before bed tonight.', taskType: 'habit' }],
  [move(10, 'Celebrate day 10 with any movement you enjoy.'),
    { title: 'Milestone: Foundation', body: 'You reached day 10. Look at your check-ins and write what you want to keep doing.', taskType: 'reflection' }],

  // ---------------------------------------------------------- Days 11–20: Consistency
  [move(15, 'Increase to 15 minutes. Split it into two sessions if needed.'),
    { title: 'Identify one barrier', body: 'Name the most common reason you skip movement and one way to work around it.', taskType: 'reflection' }],
  [move(15, 'Try the gentle morning yoga session.'),
    { title: 'Water through the day', body: 'Log water at least three times today.', taskType: 'habit' }],
  [move(15, 'A brisk walk or the core session plus a short walk.'),
    { title: 'Learn: protein at breakfast', body: 'Include a protein source at breakfast — curd, eggs, sprouts, paneer or dal.', taskType: 'learn' }],
  [move(15, 'Strength day: home strength session or the gym machine basics.'),
    { title: 'Log all meals today', body: 'Record breakfast, lunch and dinner. Missing entries are fine — just try.', taskType: 'food' }],
  [move(15, 'Easy movement. Notice your energy level before and after.'),
    { title: 'Support a newcomer', body: 'Leave an encouraging comment on a club check-in from someone on an earlier day.', taskType: 'habit' }],
  [move(15, 'Try a new activity — a sport, a dance video, or a different route.'),
    { title: 'Learn: the talk test', body: 'If you can talk comfortably, it’s easy effort; a few words at a time is hard effort. Mix both through the week.', taskType: 'learn' }],
  [move(15, 'Recovery-focused yoga or a relaxed walk.'),
    { title: 'Week 2 check-in', body: 'Which time slot worked best for you? Keep it for next week.', taskType: 'reflection' }],
  [move(15, 'Any movement.'),
    { title: 'Mindful meal', body: 'Eat one meal without your phone and notice when you feel satisfied.', taskType: 'food' }],
  [move(15, 'Strength day.'),
    { title: 'Stand up every hour', body: 'If you work seated, stand and stretch for a minute each hour today.', taskType: 'habit' }],
  [move(15, 'Celebrate day 20 with your favourite movement.'),
    { title: 'Milestone: Consistency', body: 'You reached day 20. Compare your first and second ten days: what changed?', taskType: 'reflection' }],

  // ---------------------------------------------------------- Days 21–30: Progress
  [move(20, 'Step up to 20 minutes.'),
    { title: 'Review your records', body: 'Open My Journey and look at your last three weeks. Note one thing that improved.', taskType: 'reflection' }],
  [move(20, 'Strength day: add one extra set or a few more reps if it feels good.'),
    { title: 'Learn: progressive overload', body: 'Small, gradual increases — a few reps, a little weight, a few minutes — help you progress safely.', taskType: 'learn' }],
  [move(20, 'Brisk walk with two 1-minute faster intervals.'),
    { title: 'Plan your plate', body: 'Aim for half vegetables, a quarter protein, a quarter grains at one meal.', taskType: 'food' }],
  [move(20, 'Yoga or mobility work.'),
    { title: 'Consistent bedtime', body: 'Go to bed within 30 minutes of your usual time.', taskType: 'habit' }],
  [move(20, 'Any movement. Try going a little further or a little longer.'),
    { title: 'Ask an expert', body: 'Have a question about your routine? Submit it through Experts — a qualified professional will review it.', taskType: 'learn' }],
  [move(20, 'Strength day.'),
    { title: 'Snack swap', body: 'Swap one packaged snack for fruit, roasted chana or nuts.', taskType: 'food' }],
  [move(20, 'Easy recovery movement.'),
    { title: 'Week 3 check-in', body: 'Share one small win with the club.', taskType: 'reflection' }],
  [move(20, 'Mix easy and harder minutes today.'),
    { title: 'Water target', body: 'Reach your own water target today and log it.', taskType: 'habit' }],
  [move(20, 'Strength or a sport you enjoy.'),
    { title: 'Learn: rest days matter', body: 'Muscles adapt during recovery. Easy days help you keep going.', taskType: 'learn' }],
  [move(20, 'Celebrate day 30 with a session you enjoy.'),
    { title: 'Milestone: Progress', body: 'You reached day 30. Write which routine you want to continue after the programme.', taskType: 'reflection' }],

  // ---------------------------------------------------------- Days 31–40: Continuation
  [move(25, 'Step up to 25 minutes, or two shorter sessions.'),
    { title: 'Design your next routine', body: 'Pick 3 days per week and an activity for each that you will continue after day 40.', taskType: 'reflection' }],
  [move(25, 'Strength day.'),
    { title: 'Cook one simple meal', body: 'Make one home-cooked meal and log it.', taskType: 'food' }],
  [move(25, 'Try your planned routine for the first time.'),
    { title: 'Invite someone', body: 'Invite a friend or family member to move with you today.', taskType: 'habit' }],
  [move(25, 'Yoga or a gentle walk.'),
    { title: 'Learn: motivation follows action', body: 'Starting is the hardest part. Commit to just 5 minutes — you can stop after that.', taskType: 'learn' }],
  [move(25, 'Any movement.'),
    { title: 'Reflect on food', body: 'Look back at your food logs. Which meals left you feeling best?', taskType: 'reflection' }],
  [move(25, 'Strength day.'),
    { title: 'Screen-free walk', body: 'Take a short walk without headphones or your phone.', taskType: 'habit' }],
  [move(25, 'Recovery movement.'),
    { title: 'Week 4 check-in', body: 'Share your plan for after day 40 with the club.', taskType: 'reflection' }],
  [move(25, 'Repeat your favourite session from the programme.'),
    { title: 'Thank someone', body: 'Thank a club member or expert who helped you.', taskType: 'habit' }],
  [move(25, 'Any movement — enjoy it.'),
    { title: 'Prepare your next block', body: 'Choose your next club or challenge, or set your own weekly goal.', taskType: 'reflection' }],
  [move(25, 'Finish with any movement you love.'),
    { title: 'Milestone: Continuation', body: 'Day 40. Look back at your journey and write what you are proud of.', taskType: 'reflection' }],
];
