"use client";

import { useState } from "react";
import Link from "next/link";
import RetroNav from "../../components/RetroNav";
import RetroSidebar from "../../components/RetroSidebar";



const firstPosts = [
  { id: 1, user: "MOON8CHOXO", image: "/posts/dexter.jpg", text: "Does anyone knows the episode where dexter made didi a slime monster ?", comments: [] },
];

const css = `
  @import url('https://fonts.googleapis.com/css2?family=Chewy&family=Fredoka:wght@400;600&display=swap');
  body { margin: 0; }
  .page { --ink: #2b1b5a;
   box-sizing: border-box;
    min-height: 100vh; padding: 24px;
    color: var(--ink); font-family: Fredoka, sans-serif;
    background: #fbf5e0 radial-gradient(#f3dfa0 18%, transparent 20%);
    background-size: 28px 28px; }
  .btn, .page input, .post {
   border: 3px solid var(--ink);
   box-shadow: 4px 4px 0 var(--ink); }
  .btn { font: 1.1rem Chewy, cursive;
   background: #ffe45c;
  color: var(--ink); border-radius: 16px; padding: 7px 18px; text-align: center; text-decoration: none; cursor: pointer; transition: transform .12s; }
  .btn:hover { background: #ff7eb6; transform: translateY(-3px) rotate(-2deg); }
  .btn.on { background: #3ed6c4; animation: pop .3s; }
  .bar { display: flex; flex-wrap: wrap; align-items: center; gap: 20px; background: #2e3085; color: #fff; border-radius: 22px; padding: 12px 18px; font-family: Chewy, cursive; }
  .push { margin-left: auto; color: #fff; text-decoration: none; }
  .body { display: flex; flex-wrap: wrap; gap: 32px; margin-top: 28px; }
  .side { display: flex; flex-direction: column; gap: 14px; width: 160px; }
  .feed { flex: 1; min-width: 260px; max-width: 620px; display: flex; flex-direction: column; gap: 28px; }
  .post { background: #fff; border-radius: 22px; padding: 18px; animation: pop .4s; }
  .post img, .post video { display: block; max-width: 100%; margin: 12px auto; border-radius: 14px; }
  .text { background: #e4e0f5; border-radius: 24px; padding: 14px 20px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 12px; }
  .page input { flex: 1; min-width: 140px; border-radius: 30px; padding: 8px 14px; font: inherit; }
  .comment { margin-top: 12px; }
  .reply { margin: 6px 0 0 28px; border-left: 3px solid #ff7eb6; padding-left: 10px; }
  .small { background: none; border: 0; color: #2e3085; font-weight: 600; cursor: pointer; }
  @keyframes pop { from { transform: scale(.85); } }
  .right { display: flex; flex-direction: column; align-items: flex-end; gap: 24px; flex: 1; min-width: 200px; }
.panda { position: sticky; top: 24px; width: 100%; max-width: 320px; animation: float 4s ease-in-out infinite; }
@keyframes float { 50% { transform: translateY(-12px); } }
`;


function Send({ placeholder, onSend, media }) {
  const [text, setText] = useState("");
  const [file, setFile] = useState(null);
  function submit(e) {
    e.preventDefault();
    if (!text.trim() && !file) return;
    onSend(text.trim(), file);
    setText("");
    setFile(null);
  }
  return (
    <form className="row" onSubmit={submit}>
      <input aria-label={placeholder} placeholder={placeholder} value={text} onChange={(e) => setText(e.target.value)} />
      {media && (
        <label className="btn">
          📷 {file ? file.name.slice(0, 18) : "Photo / video"}
          <input type="file" accept="image/*,video/*" hidden onChange={(e) => setFile(e.target.files[0] || null)} />
        </label>
      )}
      <button className="btn">Send</button>
    </form>
  );
}

function Comment({ comment, onReply }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="comment">
      <b>You:</b> {comment.text}
      <button className="small" onClick={() => setOpen(!open)}>Reply</button>
      {comment.replies.map((r, i) => <div className="reply" key={i}><b>You:</b> {r}</div>)}
      {open && <Send placeholder="Write a reply..." onSend={(t) => { onReply(t); setOpen(false); }} />}
    </div>
  );
}

function Post({ post, onChange }) {
  const [on, setOn] = useState({});
  const [showComments, setShowComments] = useState(false);
  const toggle = (name) => setOn({ ...on, [name]: !on[name] });

  const addComment = (text) =>
    onChange({ ...post, comments: [...post.comments, { text, replies: [] }] });

  const addReply = (index, text) =>
    onChange({ ...post, comments: post.comments.map((c, i) => i === index ? { ...c, replies: [...c.replies, text] } : c) });

  return (
    <article className="post">
      <b>👤 {post.user}</b>
      {post.image && <img src={post.image} alt="Picture of the post" />}
      {post.video && <video src={post.video} controls />}
      {post.text && <p className="text">{post.text}</p>}
      <div className="row">
        <button className={on.like ? "btn on" : "btn"} onClick={() => toggle("like")}>👍 {on.like ? 1 : 0}</button>
        <button className="btn" onClick={() => setShowComments(!showComments)}>💬 {post.comments.length}</button>
        <button className={on.repost ? "btn on" : "btn"} onClick={() => toggle("repost")}>🔁 {on.repost ? "Reposted" : "Repost"}</button>
        <button className={on.save ? "btn on" : "btn"} onClick={() => toggle("save")}>🔖 {on.save ? "Saved" : "Save"}</button>
      </div>
      {showComments && (
        <div>
          {post.comments.map((c, i) => <Comment key={i} comment={c} onReply={(t) => addReply(i, t)} />)}
          <Send placeholder="Write a comment..." onSend={addComment} />
        </div>
      )}
    </article>
  );
}

export default function Posts() {
  const [posts, setPosts] = useState(firstPosts);
  const [adding, setAdding] = useState(false);

  function addPost(text, file) {
    const url = file ? URL.createObjectURL(file) : null;
    const isVideo = file?.type.startsWith("video/");
    const post = { id: Date.now(), user: "You", text, comments: [], image: isVideo ? null : url, video: isVideo ? url : null };
    setPosts([post, ...posts]);
    setAdding(false);
  }

  return (
    <div className="page">
      <style>{css}</style>
      <RetroNav mode="app" />

      <div className="body">
        <RetroSidebar />

        <main className="feed">
          {adding && <Send media placeholder="What do you want to post?" onSend={addPost} />}
          {posts.map((p) => (
            <Post key={p.id} post={p} onChange={(updated) => setPosts(posts.map((x) => x.id === updated.id ? updated : x))} />
          ))}
        </main>

       <div className="right">
            <button className="btn" aria-label="New post" onClick={() => setAdding(!adding)}>➕</button>
             <img src="/panda.png" alt="" className="panda" />
        </div>
      </div>
    </div>
  );
}