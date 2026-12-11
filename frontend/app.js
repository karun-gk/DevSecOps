const postsContainer = document.querySelector("#posts");
const postCount = document.querySelector("#post-count");
document.querySelector("#year").textContent = new Date().getFullYear();

function createPostCard(post) {
  const article = document.createElement("article");
  article.className = "post-card";

  const category = document.createElement("p");
  category.className = "category";
  category.textContent = post.category;

  const title = document.createElement("h3");
  title.textContent = post.title;

  const summary = document.createElement("p");
  summary.className = "summary";
  summary.textContent = post.summary;

  const date = document.createElement("time");
  date.dateTime = post.published_at;
  date.textContent = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" })
    .format(new Date(`${post.published_at}T00:00:00`));

  article.append(category, title, summary, date);
  return article;
}

async function loadPosts() {
  try {
    const response = await fetch("/api/posts", { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`Request failed (${response.status})`);
    const { posts } = await response.json();
    if (!Array.isArray(posts)) throw new Error("The API returned an invalid response");

    postsContainer.replaceChildren(...posts.map(createPostCard));
    if (posts.length === 0) {
      postsContainer.innerHTML = '<p class="message">No notes have been published yet.</p>';
    }
    postCount.textContent = `${posts.length} ${posts.length === 1 ? "note" : "notes"}`;
  } catch (error) {
    const message = document.createElement("p");
    message.className = "message error";
    message.textContent = "Notes are temporarily unavailable. Please try again later.";
    postsContainer.replaceChildren(message);
    postCount.textContent = "Service unavailable";
    console.error("Could not load notes:", error.message);
  }
}

loadPosts();
