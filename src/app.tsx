import { useEffect } from 'preact/hooks';
import { useRoute, href } from './lib/router';
import { Home } from './pages/Home';
import { CoursePage } from './pages/CoursePage';
import { LessonPage } from './pages/LessonPage';
import { QuizPage } from './pages/QuizPage';
import { ReviewPage } from './pages/ReviewPage';
import { About } from './pages/About';
import { PracticePage } from './pages/PracticePage';
import { useProgress, dueCards } from './lib/progress';

export function App() {
  const r = useRoute();
  const p = useProgress();
  const missed = dueCards(p).due.length;
  useEffect(() => {
    document.title = r.name === 'home' ? 'Chess Strategy Trainer' : `Chess Strategy Trainer · ${r.name[0].toUpperCase()}${r.name.slice(1)}`;
  }, [r.name]);
  return (
    <>
      <header class="topbar">
        <a class="brand" href={href.home()}><span class="logo">♞</span> <span class="brand-text">Strategy Trainer</span></a>
        <nav>
          <a href={href.course('opening')}>Opening</a>
          <a href={href.course('middlegame')}>Middlegame</a>
          <a href={href.course('endgame')}>Endgame</a>
          <a href={href.course('practical')}>Practical</a>
          <a href={href.review()}>Review{missed ? <span class="badge">{missed}</span> : null}</a>
          <a href={href.about()} title="About & settings">⚙</a>
        </nav>
      </header>
      <main>
        {r.name === 'home' && <Home />}
        {r.name === 'course' && <CoursePage id={r.id} />}
        {r.name === 'lesson' && <LessonPage id={r.id} step={r.step} />}
        {r.name === 'quiz' && <QuizPage course={r.course} />}
        {r.name === 'practice' && <PracticePage id={r.id} />}
        {r.name === 'review' && <ReviewPage />}
        {r.name === 'about' && <About />}
      </main>
    </>
  );
}
