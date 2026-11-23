GATE Prep Tracker: Feature and Insight Ideas
A feature set for a shared daily study tracker for two GATE aspirants, grouped so you can decide what goes in the MVP and what comes later.
Core tracking (MVP)
• Study session timer: start/stop (or Pomodoro), tagged with subject and topic. Also allow manual entry for when you forget to start it.
• Daily log: what you studied, e.g. "Operating Systems → Deadlocks", with the type of work (lecture, notes, problem practice, revision, mock test).
• Daily targets: hours goal plus a topic/question goal, with a done/not done check.
• Syllabus tracker: the full GATE syllabus as a checklist (subject → topic). Each topic has a status: not started, learning, revised, mastered.
• Calendar heatmap: GitHub-style, with color by hours studied. Click a day to see its log.
Gamification
• Streaks: the daily streak, with one or two "freeze" days a month so a single sick day doesn't kill motivation.
• XP and levels: XP for study minutes, questions solved, topics completed and mock tests taken. Weight deep-focus sessions more than passive reading.
• Badges: "7-day streak", "100 hours", "First mock above 60", "Finished Algorithms".
• Weekly leaderboard with your friend: friendly competition on hours, XP, or consistency. Also add co-op goals, like "together hit 40 hours this week", so it isn't only competitive.
• Penalty/reward pot: whoever misses the weekly target buys the other chai or dinner. It's silly but it works.
Insights worth including
• Time per subject vs. its GATE weightage: shows where you're over- or under-investing. This is probably the most useful chart.
• Best study hours: which time of day you actually log the most focused time.
• Consistency score: days studied out of the last 30, not just total hours. Total hours can hide bursty behavior.
• Planned vs. actual: weekly target against what really happened.
• Weak-topic detection: tie accuracy from practice questions and mock tests to topics, and flag anything below a threshold.
• Revision reminders: spaced repetition on topics (revise after 1, 3, 7, 21 days), so "learned" topics don't decay.
• Burnout warnings: for example, 10+ hours for several days in a row, or a sharp productivity drop.
• Weekly/monthly report: auto-generated summary for each of you, with the top wins and the one thing to fix.
Mock test and practice module
• Log each mock: score, accuracy, time, section-wise marks.
• Tag every wrong question with a reason: concept gap, silly mistake, time pressure, or guess.
• Score trend graph and a "mistake notebook" you can revisit.
• A countdown to the exam date and a pace check: "at this rate you'll finish the syllabus by X."
Accountability features for two people
• Shared dashboard where you can see each other's daily status.
• Daily check-in note ("today's plan" / "what I actually did").
• Nudges when your partner hasn't logged anything by evening.
• Optional "study together" live session: both timers run at once.
Nice extras later
• Study-music or focus-mode page, distraction blocker reminders.
• Notes/links per topic (resources, PDFs, YouTube lectures).
• Export to CSV or a PDF progress report.
• A phone-friendly layout or PWA so logging is quick.
Suggested build order
1.  Auth, timer, daily log, subject/topic tagging
2.  Calendar heatmap and streaks
3.  Syllabus checklist
4.  Insights charts (time by subject, consistency)
5.  Friend leaderboard and co-op goals
6.  Mock test tracker and revision reminders
A FastAPI + SQLModel backend with a React frontend would suit this well. The data model is simple: users, subjects, topics, sessions, goals, mocks.