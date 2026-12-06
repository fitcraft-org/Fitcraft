import type { PhotoName } from '@/lib/photos';

export type NewsTopic = 'Running' | 'Food' | 'Yoga' | 'Sleep' | 'Mind';
export const NEWS_TOPICS: NewsTopic[] = ['Running', 'Food', 'Yoga', 'Sleep', 'Mind'];

export interface ArticleSection {
  /** Optional sub-heading. */
  heading?: string;
  paragraphs: string[];
  /** Optional bullet list shown after the paragraphs. */
  list?: string[];
}

export interface Article {
  slug: string; // kebab-case, unique
  topic: NewsTopic;
  title: string; // headline, sentence case
  minutes: number; // honest reading time at ~200 words per minute
  photo: PhotoName; // one of the bundled photos
  dek: string; // one-sentence summary shown under the headline
  publishedAt: string; // ISO date
  sections: ArticleSection[];
  /** Named public sources the advice follows, e.g. "WHO guidelines on physical activity and sedentary behaviour (2020)". Names only, no URLs. */
  sources: string[];
}

/** Starter articles bundled with the app, newest first. */
export const ARTICLES: Article[] = [
  {
    slug: 'running-in-the-rain-five-checks',
    topic: 'Running',
    title: 'Running in the rain: five checks before you head out',
    minutes: 3,
    photo: 'run',
    dek: 'Rain can make for a cool, quiet run, as long as you check the sky, your route, your visibility, your footing and your kit before you go.',
    publishedAt: '2026-11-17',
    sections: [
      {
        paragraphs: [
          'A rainy run can be one of the best of the year. The air is cooler, the roads are quieter and the dust settles. The northeast monsoon season runs into December along the Tamil Nadu coast and nearby areas, so plenty of us are lacing up under grey skies this month.',
          'Rain itself is rarely the problem. Lightning, flooded roads, poor visibility and slippery surfaces are. Run through these five checks before you step out.',
        ],
      },
      {
        heading: '1. Is there thunder or lightning?',
        paragraphs: [
          'This is the check that decides whether you go at all. If you can hear thunder, lightning is close enough to be a danger. Stay in and swap the run for a home workout, or wait it out.',
          'Look at the IMD forecast or your local weather alerts before you leave, and look at the sky. If a storm builds while you’re out, get inside a solid building or a hard-topped vehicle with the windows up. Don’t shelter under a lone tree, and keep away from electric poles, open grounds and water. Once the storm passes, wait at least 30 minutes after the last rumble before heading back out.',
        ],
      },
      {
        heading: '2. Is the route safe after the rain?',
        paragraphs: [
          'Waterlogged roads hide potholes, open drains and missing manhole covers. Pick a route you know well, ideally a park loop or a road with raised footpaths, and skip the streets that flood every year. Never go through water near electric poles, transformers or fallen wires.',
          'Avoid running or wading through floodwater if you can. As well as hiding hazards, it can carry infections such as leptospirosis, which can enter through cuts and scratches. If you do end up in dirty water, wash and dry your feet and legs afterwards. If you get a fever in the weeks that follow, see a doctor and mention the floodwater.',
        ],
      },
      {
        heading: '3. Can drivers see you?',
        paragraphs: [
          'Rain, spray and fogged-up windscreens all cut a driver’s view, and dim early-morning light makes it worse. Wear bright or light colours with reflective strips, and carry a small light if it’s still dark.',
          'Where there’s no footpath, run on the right-hand side of the road, facing oncoming traffic, so you can see what’s coming. Go single file with friends. Leave the earphones at home today, or keep the volume low enough to hear horns and engines.',
        ],
      },
      {
        heading: '4. Will your shoes grip?',
        paragraphs: [
          'Wet roads are slippery in predictable places: painted road markings, metal covers, smooth tiles outside shops, wet leaves and mossy patches. Shorten your stride, land with your feet under your body and take corners slowly.',
          'Shoes with a grippy sole that isn’t worn smooth help more than anything else. Save speed work and hill sprints for a dry day. An easy run at a pace where you can chat is the right session in the rain.',
        ],
      },
      {
        heading: '5. Is your kit ready?',
        paragraphs: ['A few small things make a wet run far more comfortable:'],
        list: [
          'Light, quick-drying clothes rather than cotton, which gets heavy and rubs when soaked.',
          'A cap with a peak to keep rain out of your eyes.',
          'A little petroleum jelly where you tend to chafe, such as the inner thighs and underarms.',
          'Your phone in a sealed plastic pouch.',
          'Water. You still sweat in warm, humid rain, so drink as you normally would.',
        ],
      },
      {
        heading: 'When you get back',
        paragraphs: [
          'Change out of wet clothes soon, especially if there’s a breeze or the AC is on. Dry your feet well, including between the toes, to help prevent athlete’s foot. Stuff your shoes with newspaper and let them dry somewhere airy, away from direct heat.',
          'If any of the five checks doesn’t pass, it’s fine to move the run indoors or to another day. A skipped run costs you very little. A fall, or getting caught out in a storm, can cost a lot more.',
        ],
      },
    ],
    sources: [
      'National Disaster Management Authority (NDMA), India: guidance on thunderstorms and lightning',
      'World Health Organization (WHO): leptospirosis',
      'NHS: Athlete’s foot',
    ],
  },
  {
    slug: 'three-minute-breathing-reset',
    topic: 'Mind',
    title: 'A three-minute breathing reset you can do anywhere',
    minutes: 2,
    photo: 'breath',
    dek: 'Slow, steady breathing is a simple way to settle yourself on a stressful day, and this short routine works at your desk, on your commute or in bed.',
    publishedAt: '2026-11-13',
    sections: [
      {
        paragraphs: [
          'Stress shows up in the body quickly: tight shoulders, a clenched jaw, fast and shallow breathing. You can’t always change what’s causing it, but a few minutes of slow, regular breathing can help you feel calmer and think more clearly.',
          'This routine needs no equipment and no special posture. You can do it sitting at your desk, standing at a bus stop or lying in bed.',
        ],
      },
      {
        heading: 'The reset',
        paragraphs: ['Set a timer for three minutes if it helps, then:'],
        list: [
          'Get comfortable. Sit with your feet flat on the floor, stand with your feet hip-width apart, or lie on your back. Let your shoulders drop and unclench your jaw.',
          'Breathe in gently through your nose, letting the breath move down into your belly. Don’t force it.',
          'As you breathe in, count slowly from one to five, or to whatever number feels comfortable.',
          'Breathe out gently through your mouth, counting slowly from one to five again.',
          'Keep this rhythm going for three to five minutes. When your mind wanders, and it will, simply bring your attention back to the counting.',
        ],
      },
      {
        heading: 'Make it easier',
        paragraphs: ['A few things help, especially in the first week:'],
        list: [
          'Don’t worry about counting perfectly. A smooth, steady rhythm matters more than the numbers.',
          'Rest one hand on your belly to feel it rise and fall.',
          'If you feel light-headed, stop and breathe normally for a minute. You may be breathing too deeply or too fast.',
          'Link it to something you already do every day, like your first cup of chai or the end of your workday, so it becomes a habit.',
        ],
      },
      {
        heading: 'When to use it',
        paragraphs: ['Some good moments to try it:'],
        list: [
          'Before a presentation, an exam or a difficult conversation.',
          'On a crowded train or stuck in traffic. If you’re driving, keep your eyes open and on the road.',
          'After a workout, as part of your cool-down.',
          'In bed, when your mind won’t switch off.',
        ],
      },
      {
        heading: 'What it is, and what it isn’t',
        paragraphs: [
          'This is gentle, unforced breathing. It isn’t the same as faster, forceful techniques such as kapalbhati, which are best learnt from a qualified yoga teacher and may not suit people with high blood pressure or heart problems.',
          'Breathing exercises can help in the moment, but they aren’t a treatment for ongoing anxiety or low mood. If you’ve felt anxious, low or overwhelmed most days for more than two weeks, please talk to a doctor or counsellor. In India you can also call Tele MANAS, the government’s free mental health helpline, on 14416.',
          'If breathlessness comes with chest pain, or doesn’t settle with rest, don’t try to breathe through it. Call 112 for emergency help.',
        ],
      },
    ],
    sources: [
      'NHS: Breathing exercises for stress',
      'NHS: Depression in adults',
      'Ministry of Ayush, Government of India: Common Yoga Protocol',
    ],
  },
  {
    slug: 'group-runs-picking-a-pace',
    topic: 'Running',
    title: 'Group runs: picking a pace everyone can hold',
    minutes: 3,
    photo: 'groupRun',
    dek: 'The best group run is one where nobody gets left behind and nobody is gasping, and that starts with agreeing on an easy, shared pace.',
    publishedAt: '2026-11-10',
    sections: [
      {
        paragraphs: [
          'Running with others is one of the easiest ways to stay consistent. Someone is waiting for you at 5:30 am, so you turn up. It also counts towards the World Health Organization’s recommendation that adults get at least 150 to 300 minutes of moderate activity a week.',
          'But group runs tend to go wrong in a familiar way. The pace creeps up, newer runners drop off the back, and fewer people come the next week. The fix is simple: agree on a pace before you start, pick one that everyone can hold, and stick to it.',
        ],
      },
      {
        heading: 'Use the talk test',
        paragraphs: [
          'Most group runs should feel easy. The simplest check is the talk test. At a moderate effort you can still talk in full sentences, though you couldn’t sing. If you can only manage a few words before pausing for breath, you’re working hard, and that’s too hard for a social run.',
          'The pace on your watch is a useful guide, but effort is what counts. The same effort will be slower on a hot, humid morning or a hilly route, so let the pace drop when conditions are tough.',
        ],
      },
      {
        heading: 'Set the pace for the slowest runner',
        paragraphs: [
          'A group pace should suit the slowest person signed up for that run, not the average and certainly not the fastest. Quicker runners still get something useful: easy running is a valuable part of any week, and they can save hard efforts for another day.',
          'If your group has a wide range of abilities, split into pace groups, each with a leader who knows the target and sticks to it. Share the paces in advance in minutes per kilometre, for example 6:30 or 7:30 min/km, so people can choose the right group.',
        ],
      },
      {
        heading: 'Habits that keep a group together',
        paragraphs: ['A few small routines make a big difference:'],
        list: [
          'Leaders run level with the front of the group, not half a step ahead. Edging forward pulls everyone faster without anyone noticing.',
          'Have a sweep: an experienced runner who stays at the back so nobody ends up alone.',
          'Use regroup points. Wait at a corner or water stop every one to two kilometres until everyone has caught up.',
          'Choose loops or out-and-back routes so people can turn early without getting lost.',
          'Welcome run–walk. Short walking breaks are a sensible way for newer runners to build up, and they let them stay with the group.',
          'Count heads at the start and at the finish.',
        ],
      },
      {
        heading: 'Look after each other',
        paragraphs: [
          'Ask newcomers about their usual distance and pace before you set off, and tell them it’s fine to slow down or stop. Carry a phone, know the route, and plan water stops on warm mornings. On roads without footpaths, run single file, facing traffic.',
          'If anyone feels dizzy, has chest pain or is unusually short of breath, stop with them and get help; call 112 if it seems serious. Never encourage someone to push through those symptoms. And if you have a heart condition or another health concern, check with your doctor before joining a running group.',
          'The best measure of a group run isn’t the average pace on anyone’s watch. It’s whether everyone finishes together and wants to come back next week.',
        ],
      },
    ],
    sources: [
      'NHS: Physical activity guidelines for adults aged 19 to 64',
      'WHO guidelines on physical activity and sedentary behaviour (2020)',
    ],
  },
  {
    slug: 'protein-on-a-vegetarian-indian-plate',
    topic: 'Food',
    title: 'Getting enough protein on a vegetarian Indian plate',
    minutes: 2,
    photo: 'strength',
    dek: 'Dal, curd, paneer, chana and soy, spread across the day, can cover most people’s protein needs without anything special.',
    publishedAt: '2026-11-06',
    sections: [
      {
        paragraphs: [
          'Protein helps your body build and repair tissue, including the muscles you use when you train. A common worry for vegetarians is whether they get enough. Most people can, with a little planning, and the foods are already in a typical Indian kitchen.',
        ],
      },
      {
        heading: 'How much do you need?',
        paragraphs: [
          'ICMR-NIN’s nutrient requirements for Indians put the recommended daily protein intake for healthy adults at about 0.8 g per kilogram of body weight. For a 60 kg adult, that’s roughly 50 g a day.',
          'If you train hard most days, your needs may be somewhat higher. If you’re pregnant, older, or have a health condition, especially kidney disease, ask your doctor or a registered dietitian what’s right for you before making big changes.',
        ],
      },
      {
        heading: 'Pair cereals with pulses',
        paragraphs: [
          'Cereals and pulses each run short of different amino acids, the building blocks of protein. Eaten together, they make up for each other. That’s why traditional pairings work so well: dal-chawal, roti with dal, idli or dosa with sambar, khichdi, rajma-chawal and chole with roti.',
        ],
      },
      {
        heading: 'Good vegetarian protein sources',
        paragraphs: ['Most of these are probably in your kitchen already:'],
        list: [
          'Pulses and legumes: dal, rajma, chole, lobia, moong and masoor. Dried pulses are roughly a fifth to a quarter protein by weight before cooking.',
          'Milk, curd and buttermilk. A 200 ml glass of milk gives about 6 to 8 g of protein, depending on the milk.',
          'Paneer, with about 18 g of protein per 100 g. It’s also high in fat, so keep portions moderate.',
          'Soy foods such as tofu, soya chunks and soy milk, which are among the most protein-dense vegetarian options.',
          'Sprouts, besan, sattu and roasted chana, which make easy breakfasts and snacks.',
          'Nuts and seeds like peanuts, almonds and til. They add some protein but are high in calories, so a small handful is enough.',
        ],
      },
      {
        heading: 'Spread it through the day',
        paragraphs: [
          'Rather than one large protein-heavy dinner, aim to include a protein food at every meal. A day might look like this:',
        ],
        list: [
          'Breakfast: moong dal chilla with curd, or idli with sambar.',
          'Lunch: dal, rice or roti, a sabzi and a bowl of curd.',
          'Snack: roasted chana, sprouts chaat or a glass of buttermilk.',
          'Dinner: rajma, chole, paneer or tofu with roti and vegetables.',
        ],
      },
      {
        heading: 'Small upgrades',
        paragraphs: [
          'Make your dal a little thicker. Add peas or chana to pulao. Mix some besan into your roti dough. Have curd with lunch most days.',
          'Keep the rest of the plate balanced too. ICMR-NIN’s dietary guidelines advise plenty of vegetables, fruits, pulses and whole grains, with less oil, salt and sugar. Protein works best as part of that whole picture, not as a replacement for it.',
        ],
      },
    ],
    sources: [
      'ICMR-NIN Nutrient Requirements for Indians (2020)',
      'ICMR-NIN Dietary Guidelines for Indians (2024)',
      'ICMR-NIN Indian Food Composition Tables (2017)',
    ],
  },
  {
    slug: 'sleep-and-recovery-for-people-who-train',
    topic: 'Sleep',
    title: 'Sleep and recovery: making rest part of your training',
    minutes: 3,
    photo: 'stretch',
    dek: 'Your body adapts to training while you rest, so a regular seven to nine hours of sleep deserves a place in your plan alongside the workouts.',
    publishedAt: '2026-11-03',
    sections: [
      {
        paragraphs: [
          'Training puts your body under a bit of stress. The fitness gains come afterwards, as you recover. Sleep is one of the biggest parts of that recovery, and also one of the first things we cut when life gets busy.',
        ],
      },
      {
        heading: 'How much sleep?',
        paragraphs: [
          'Most adults need seven to nine hours a night, and sleep experts advise getting at least seven on a regular basis. People over 65 often do well on seven to eight. If you’re training hard and feel tired all the time, sleep is the first thing to look at.',
          'Regular matters as much as long. Waking up at about the same time every day, even at weekends, helps set your body clock.',
        ],
      },
      {
        heading: 'Plan backwards from early sessions',
        paragraphs: [
          'Early group runs and gym slots are common in India, partly to beat the heat. But a 5 am alarm after a midnight bedtime leaves you five hours at most. Work backwards: if you need to be up at 5 am, aim to be asleep by about 10 pm.',
          'Late dinners make this harder. Try to finish your evening meal a couple of hours before bed, and keep it lighter on nights before an early start.',
        ],
      },
      {
        heading: 'Habits that help',
        paragraphs: ['None of these are complicated, but together they add up:'],
        list: [
          'Get daylight in the morning, ideally outdoors. A morning walk or run does this for you.',
          'Have your last tea or coffee by mid-afternoon, since caffeine can keep you awake hours later.',
          'Keep the bedroom dark, quiet and comfortably cool. A fan, thick curtains or earplugs can all help.',
          'Wind down for half an hour or so before bed: dim the lights, put the phone away, read or stretch gently.',
          'Go easy on alcohol, which can make sleep lighter and more broken.',
          'If a late, hard workout leaves you wired, move it earlier or finish with a longer, easier cool-down.',
          'If you nap, keep it short and early in the afternoon so it doesn’t push back your bedtime.',
        ],
      },
      {
        heading: 'Signs you need more rest',
        paragraphs: ['Pay attention if a few of these show up together:'],
        list: [
          'You feel tired most days, not just after hard sessions.',
          'Easy runs or workouts feel unusually hard.',
          'You’re irritable, low or finding it hard to concentrate.',
          'Aches and niggles take longer than usual to settle.',
        ],
      },
      {
        paragraphs: [
          'When that happens, swap a hard session for an easy one or a rest day, and protect your sleep for a few nights. Rest is how training turns into fitness.',
        ],
      },
      {
        heading: 'When to see a doctor',
        paragraphs: [
          'See a doctor if you’ve had trouble sleeping for months, or if poor sleep is affecting your daily life even after changing your habits. Also see one if you feel very sleepy during the day despite a full night in bed, or if someone notices that you snore loudly and seem to stop breathing or gasp in your sleep. These can be signs of conditions such as insomnia or sleep apnoea, which can be treated.',
        ],
      },
    ],
    sources: [
      'National Sleep Foundation: sleep duration recommendations (2015)',
      'American Academy of Sleep Medicine and Sleep Research Society: recommended amount of sleep for a healthy adult, joint consensus statement (2015)',
      'NHS: Insomnia; Sleep apnoea',
    ],
  },
  {
    slug: 'training-in-heat-and-humidity',
    topic: 'Running',
    title: 'Training in heat and humidity: how to stay safe and keep going',
    minutes: 3,
    photo: 'hero',
    dek: 'Hot, sticky weather makes every session harder, so adjust when you train, how hard you go and what you drink, and learn the warning signs of heat illness.',
    publishedAt: '2026-10-30',
    sections: [
      {
        paragraphs: [
          'For much of the year, a lot of India trains in heat, humidity or both. Even as the north starts to cool, coastal cities such as Mumbai, Chennai and Kochi can stay warm and sticky. Heat doesn’t mean you have to stop training. It means adjusting.',
        ],
      },
      {
        heading: 'Why humidity makes it harder',
        paragraphs: [
          'Your body cools itself mainly by sweating, and sweat cools you as it evaporates. In humid air it evaporates poorly, so you heat up faster and your heart works harder at the same pace. That’s why a run that feels easy on a cool winter morning can feel tough in October. Check the “feels like” temperature, not just the number on the thermometer.',
        ],
      },
      {
        heading: 'Time it right',
        paragraphs: [
          'Train early, ideally finishing before the sun gets strong, or after sunset. Avoid hard outdoor exercise in the middle of the day: India’s heat-wave advice is to stay out of the sun between 12 noon and 3 pm on hot days. Choose shady routes that pass places to get water, or train indoors when it’s very hot.',
        ],
      },
      {
        heading: 'Go by effort, not pace',
        paragraphs: [
          'Expect to be slower in the heat, sometimes much slower, and that’s fine. Run at an effort where you can still talk in sentences, shorten the session and add walking breaks. Save fast sessions for cooler days or an indoor track.',
          'If you’ve just moved somewhere hotter or are coming back after a break, ease in. The body adapts to heat gradually, over roughly one to two weeks of regular, shorter sessions.',
        ],
      },
      {
        heading: 'Drink, and replace salt on long sessions',
        paragraphs: [
          'Start well hydrated. Drink water through the day, and have a glass before you head out. During the run, sip regularly and drink when you feel thirsty. Pale yellow urine is a simple sign you’re drinking enough; dark yellow means you need more.',
          'In sessions longer than about an hour, or if you sweat heavily, you lose salt as well as water. ORS, nimbu pani with a pinch of salt, or buttermilk are familiar ways to replace both. Don’t force down large amounts of plain water well beyond your thirst, as drinking far too much can also be harmful.',
        ],
      },
      {
        heading: 'Dress for it',
        paragraphs: ['Small choices help you stay cooler:'],
        list: [
          'Loose, light-coloured, breathable clothing.',
          'A cap or hat, and sunscreen on exposed skin.',
          'Water with you, or a route that passes places to refill.',
          'A running partner, or someone at home who knows your route, on very hot days.',
        ],
      },
      {
        heading: 'Know the warning signs',
        paragraphs: [
          'Heat exhaustion can bring a headache, dizziness, feeling sick, heavy sweating with pale and clammy skin, cramps, fast breathing or a fast pulse, and intense thirst. If you or a running partner feels this way, stop. Move to shade or somewhere cool, lie down with the feet slightly raised, sip water or ORS, and cool the skin with water and fanning. People usually start to feel better within about 30 minutes.',
          'Heatstroke is a medical emergency. Call 112 or 108 straight away if someone is still unwell after 30 minutes of rest and cooling, feels hot but has stopped sweating, is confused, has a fit or loses consciousness. Keep cooling them while you wait for help.',
        ],
      },
      {
        heading: 'When to check with your doctor',
        paragraphs: [
          'If you have a heart condition, high blood pressure, diabetes or kidney disease, are pregnant, or take regular medicines, ask your doctor how to train safely in hot weather. Some medicines change how the body handles heat and fluids.',
        ],
      },
    ],
    sources: [
      'National Disaster Management Authority (NDMA), India: heat wave do’s and don’ts',
      'NHS: Heat exhaustion and heatstroke',
      'ACSM position stand: Exertional heat illness during training and competition (2007)',
    ],
  },
  {
    slug: 'surya-namaskar-for-beginners',
    topic: 'Yoga',
    title: 'Surya Namaskar for beginners: how to start safely',
    minutes: 3,
    photo: 'yoga',
    dek: 'Twelve linked positions, done slowly and with steady breathing, make a gentle full-body warm-up, and here’s how to learn them without straining.',
    publishedAt: '2026-10-27',
    sections: [
      {
        paragraphs: [
          'Surya Namaskar, or Sun Salutation, is a flowing sequence of twelve positions linked with the breath. Many of us first learnt it at school. Done slowly, it moves the arms, legs, back and hips, and it makes a good morning warm-up.',
          'Different yoga traditions teach slightly different versions. The one below is a common form. If you have a teacher, follow the version they teach.',
        ],
      },
      {
        heading: 'Before you begin',
        paragraphs: ['Set yourself up well:'],
        list: [
          'Practise on an empty stomach, first thing in the morning or two to three hours after a meal.',
          'Use a non-slip mat or rug on a flat floor, with room to stretch out.',
          'Wear comfortable clothes that let you move freely.',
          'Breathe through your nose, and don’t hold your breath. As a rule, breathe in as you lift or open up, and out as you fold or lower.',
        ],
      },
      {
        heading: 'The twelve positions',
        paragraphs: ['Move slowly from one to the next:'],
        list: [
          'Pranamasana (prayer pose): stand tall with your palms together at your chest.',
          'Hasta Uttanasana (raised arms): breathe in and lift your arms overhead, leaning back only slightly.',
          'Hasta Padasana (standing forward bend): breathe out and fold forward from the hips. Bend your knees as much as you need to bring your hands to the floor.',
          'Ashwa Sanchalanasana (low lunge): breathe in and step your right leg back, lowering the knee. Look ahead.',
          'Dandasana (plank): step your left leg back so your body makes a straight line. Lower your knees to the floor if you need to.',
          'Ashtanga Namaskara (eight-point salute): breathe out and lower your knees, chest and chin to the floor, hips slightly raised.',
          'Bhujangasana (cobra): breathe in, slide forward and lift your chest, elbows bent and close to your sides. Keep it low.',
          'Parvatasana (mountain pose): breathe out and lift your hips into an upside-down V. Your heels don’t need to touch the floor.',
          'Ashwa Sanchalanasana (low lunge): breathe in and step your right foot forward between your hands.',
          'Hasta Padasana: breathe out, bring your left foot forward and fold.',
          'Hasta Uttanasana: breathe in and rise slowly, arms overhead.',
          'Pranamasana: breathe out and bring your palms back to your chest.',
        ],
      },
      {
        paragraphs: [
          'That’s half a round. Repeat it leading with your left leg to complete one full round.',
        ],
      },
      {
        heading: 'Go gently',
        paragraphs: ['Surya Namaskar should feel steady, not strained:'],
        list: [
          'Start with two or three full rounds, slowly. Add more over the weeks as it starts to feel easy.',
          'Bend your knees in the forward folds and keep the backbends small. Flexibility comes with time.',
          'Come up slowly from forward bends so you don’t feel dizzy.',
          'Stop if you feel sharp pain, dizziness or breathlessness. A mild stretch is fine; pain is not.',
          'Fast, repeated rounds are a more vigorous practice. Build up to them only once the slow version feels comfortable.',
        ],
      },
      {
        heading: 'Check first if this applies to you',
        paragraphs: [
          'Talk to your doctor before you start, and learn from a qualified yoga teacher, if you have high blood pressure, a heart condition, back or neck problems, a hernia, a recent injury or surgery, or if you’re pregnant. The sequence includes forward bends, backbends and head-down positions that you may need to change or skip.',
          'If you finish feeling warm and loose rather than strained, you’ve got it right.',
        ],
      },
    ],
    sources: [
      'Ministry of Ayush, Government of India: Common Yoga Protocol',
      'NHS: A guide to yoga',
    ],
  },
  {
    slug: 'eating-before-a-morning-workout',
    topic: 'Food',
    title: 'Eating before a morning workout: what to have and when',
    minutes: 3,
    photo: 'meal',
    dek: 'Whether you train on an empty stomach or need a little fuel first, a few simple Indian breakfast options can leave you feeling steady rather than heavy.',
    publishedAt: '2026-10-23',
    sections: [
      {
        paragraphs: [
          'Morning workouts raise a common question: should you eat first? There’s no single right answer. It depends on how long and how hard you train, how early you’re up, and how your stomach copes.',
        ],
      },
      {
        heading: 'Short, easy sessions',
        paragraphs: [
          'For a walk, a gentle yoga class or an easy run of up to about an hour, many people feel fine with just water. If you feel shaky, dizzy or weak when you exercise before breakfast, have something small first.',
          'If you have diabetes, especially if you take insulin or other medicines that can lower blood sugar, talk to your doctor before exercising without eating, and about how to plan food and medicines around training.',
        ],
      },
      {
        heading: 'The closer to training, the lighter the food',
        paragraphs: [
          'Sports nutrition guidance has a useful rule of thumb: the nearer you are to your workout, the smaller and simpler your food should be.',
        ],
        list: [
          'Two to three hours before: a normal breakfast is usually comfortable. This suits mid-morning sessions.',
          'About an hour before: a light snack that is mostly carbohydrate, with a little protein if it sits well.',
          '15 to 30 minutes before: something small and easy to digest, like a banana or a couple of dates.',
        ],
      },
      {
        heading: 'Easy Indian options before you train',
        paragraphs: [
          'Just before training, keep fat, fibre and spice low. They take longer to digest and are more likely to cause cramps or an upset stomach mid-workout. These usually sit well:',
        ],
        list: [
          'A ripe banana, or two or three dates.',
          'Two idlis with a little chutney.',
          'A small bowl of poha or upma, made without too much oil.',
          'A slice or two of toast with honey or a thin layer of peanut butter.',
          'A small glass of milk, or curd with fruit, if dairy agrees with you before exercise.',
        ],
      },
      {
        heading: 'What to drink',
        paragraphs: [
          'Have a glass of water when you wake up; you’ve gone several hours without any. Your usual chai or coffee is fine if your stomach is used to it. For sessions under an hour, water is all you need during the workout itself.',
        ],
      },
      {
        heading: 'After training: a proper breakfast',
        paragraphs: [
          'Within a couple of hours of finishing, eat a balanced breakfast with some carbohydrate and some protein. Good choices include idli or dosa with sambar, besan or moong dal chilla, vegetable poha or upma with a bowl of curd, paneer bhurji with roti, or eggs if you eat them. Add fruit or vegetables where you can.',
          'This is also a better time for heavier favourites like parathas. Enjoy them, but go easy on added ghee and butter. ICMR-NIN’s dietary guidelines advise keeping fats, salt and sugar in check.',
        ],
      },
      {
        heading: 'Test it on training days',
        paragraphs: [
          'Everyone’s stomach is different. Try out your routine on ordinary training days, not on the morning of a race or a big event. Note what you ate and how you felt; it can take a few tries to find what works for you.',
        ],
      },
    ],
    sources: [
      'ICMR-NIN Dietary Guidelines for Indians (2024)',
      'Nutrition and athletic performance: joint position statement of the Academy of Nutrition and Dietetics, Dietitians of Canada and the American College of Sports Medicine (2016)',
    ],
  },
];

export function articleBySlug(slug: string): Article | undefined {
  return ARTICLES.find((a) => a.slug === slug);
}
