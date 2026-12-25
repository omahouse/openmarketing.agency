/**
 * The launch film's upload to YouTube asks the owner one thing, in every campaign mode: do they like the film? A yes
 * uploads it to their channel, whenever it comes, and OMA puts its link into the Product Hunt page. A no says what to
 * change, and OMA makes the film again and asks again, or launches without a film. oma-agent marks the draft
 * (`launch_film`), and every screen that shows it takes its words from here, so they all ask the same.
 */

export type Film = { launchFilm?: boolean; platformWait?: object };

/** Whether it asks the film's question. A yes stands while YouTube has OMA wait; when YouTube keeps refusing, the film
 * comes back like any other post, with what YouTube said and the time it named. */
export const isLaunchFilm = (item: Film | null | undefined) => item?.launchFilm === true && !item.platformWait;

/** The question, and what a yes does. Two lines on a phone's card, so the card keeps its height. */
export const filmQuestion = "Do you like this film? If yes, OMA uploads it to YouTube and uses it in your Product Hunt launch.";
export const filmYes = "Yes, upload it";
export const filmNo = "No, change it";
/** The yes for a title or description they corrected on the way. */
export const filmSaveYes = "Save and upload it";

/** When it goes out: whenever the owner says yes. */
export const filmWhen = "Goes on YouTube when you say yes";
/** After a yes. */
export const filmApproved = "Approved. OMA uploads it to YouTube in a few minutes, then adds it to your Product Hunt launch.";
/** While YouTube isn't connected, the yes waits for it. */
export const filmConnect = "Do you like this film? If yes, connect YouTube so OMA can upload it for your launch.";

/** What a no asks: the change they want, or a launch without a film. */
export const filmChange = {
  title: "What should change?",
  about: "OMA changes the film and asks you again.",
  words: "In your words",
  example: "Such as: show the product sooner, and use calmer music.",
  send: "Change it",
  none: "Launch without a film",
};

/** After a no: with something to change the film is made again, without it the launch goes on without one. */
export const filmRefused = (change: boolean) => change ? "OMA changes the film and asks you again."
  : "Your launch goes on without a film. You can put it back from History.";
