import { Button } from './Button';
import './components.css';

export interface ProfileCardProps {
  name: string;
  role: string;
  bio: string;
  tags: string[];
  isNew?: boolean;
}

export function ProfileCard({ name, role, bio, tags, isNew = false }: ProfileCardProps) {
  return (
    <article className="card">
      <header className="card-header">
        <div className="avatar" aria-hidden="true">
          {name.slice(0, 1)}
        </div>
        <div>
          <h2 className="card-name">{name}</h2>
          <p className="card-role">{role}</p>
        </div>
        {isNew && <span className="badge">NEW</span>}
      </header>
      <p className="card-bio">{bio}</p>
      <ul className="tags">
        {tags.map((tag) => (
          <li key={tag} className="tag">
            {tag}
          </li>
        ))}
      </ul>
      <footer className="card-actions">
        <Button variant="primary">Follow</Button>
        <Button variant="secondary">Message</Button>
      </footer>
    </article>
  );
}
