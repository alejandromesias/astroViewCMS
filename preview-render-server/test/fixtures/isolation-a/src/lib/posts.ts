import { getCollection } from 'astro:content';

// The state of the site: the posts, read once for the life of the process.
let cache: Awaited<ReturnType<typeof getCollection>> | undefined;

export async function allPosts() {
  cache ??= await getCollection('posts');
  return cache;
}
