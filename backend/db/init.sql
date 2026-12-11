CREATE TABLE IF NOT EXISTS posts (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title text NOT NULL,
  summary text NOT NULL,
  category text NOT NULL,
  published_at date NOT NULL
);

INSERT INTO posts (title, summary, category, published_at)
SELECT seed.title, seed.summary, seed.category, seed.published_at::date
FROM (VALUES
  ('Ship smaller, safer containers', 'A practical checklist for multi-stage builds, non-root users, and image scanning.', 'Containers', '2026-02-14'),
  ('Policy before production', 'Use Kubernetes policy and least-privilege service accounts to make secure defaults repeatable.', 'Kubernetes', '2026-03-02'),
  ('Make the pipeline prove it', 'Treat tests, dependency review, and infrastructure checks as release evidence.', 'CI/CD', '2026-03-18')
) AS seed(title, summary, category, published_at)
WHERE NOT EXISTS (SELECT 1 FROM posts);
