export function candidateText(game) {
  return [
    `Title: ${game.name}`,
    game.genres.length ? `Genres: ${game.genres.slice(0, 8).join(", ")}` : "",
    game.themes.length ? `Themes: ${game.themes.slice(0, 12).join(", ")}` : "",
    game.keywords.length ? `Tags: ${game.keywords.slice(0, 12).join(", ")}` : "",
    game.playerPerspectives.length ? `Perspective: ${game.playerPerspectives.slice(0, 4).join(", ")}` : "",
    game.platforms.length ? `Platforms: ${game.platforms.slice(0, 8).join(", ")}` : "",
    game.summary ? `Description: ${game.summary.slice(0, 700)}` : "",
  ].filter(Boolean).join("\n");
}
