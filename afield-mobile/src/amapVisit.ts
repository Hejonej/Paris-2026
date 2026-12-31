// A link copied in 고덕지도 for a place search is not a post to save: the clipboard offer stays quiet meanwhile.
let until = 0;
export const goingToAmap = () => void (until = Date.now() + 15 * 60000);
export const inAmapVisit = () => Date.now() < until;
