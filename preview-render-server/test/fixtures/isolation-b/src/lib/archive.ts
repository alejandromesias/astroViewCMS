import { getCollection } from 'astro:content';

// The state of the site, on one route only: the archive reads the posts once for the life of the process.
let cache: Awaited<ReturnType<typeof getCollection>> | undefined;

export async function archivePosts() {
  cache ??= await getCollection('posts');
  return cache;
}
