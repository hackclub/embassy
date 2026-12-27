import {
	CREDITS_PER_HOUR,
	MAX_COLLABORATORS_PER_PROJECT,
	MAX_PENDING_SUBMISSIONS_PER_USER,
	MAX_PROJECT_MEMBERS,
	zineCreditsPerHour,
} from '@/lib/constants';
import { STREAK_DAY_SECONDS } from '@/lib/daily-streak';
import { embassyEndText } from '@/lib/embassyEnd';
import { activeReferralMinHours, referralAttachWindowDays } from '@/lib/referrals';
import { giftMaxOpen } from '@/lib/shopGiftCode';
import { shopRegionLabels, shopRegions } from '@/lib/shop-regions';
import { shopTerms } from '@/lib/shop-terms';
import { STREAK_FREEZE_COST } from '@/lib/services/streak-freeze.service';

const streakDayHours = STREAK_DAY_SECONDS / 3600;
const regionList = shopRegions.map((region) => shopRegionLabels[region]).join(', ');
const termsText = shopTerms.join(' ');

// plain text facts for the bot prompt: every fact comes from this repo's own
// maker-facing pages, guides and constants, and nothing else goes in
export function embassyKnowledge(): string {
	return `WHAT EMBASSY IS
Embassy is a Hack Club program: build a real project, track the hours (Hackatime for software, an Embassy journal for hardware), and earn a physical Hack Club Passport or ID. Both cards work with Attend to check in at Hack Club events, and they are a nice keepsake on their own. You sign in with your Hack Club account. Real people read every project, and it is a small team, so please be patient with review and shipping times.
About eight tracked hours is enough for a Passport, seven for an ID, and fifteen for both. Embassy ends on ${embassyEndText()}.

STAMPS
Approved hours are paid in stamps, the currency the shop takes: ${CREDITS_PER_HOUR} stamps per tracked hour. If you add a zine to your project and your reviewer accepts it, the rate is ${zineCreditsPerHour} stamps per hour instead. The zine has to be made by you, not by AI: put the PDF in your repo and a picture of it in your README. Your balance shows at /me/shop.

HOW TO SHIP A PROJECT
Projects live at /me/projects. Fill in the title, description, track, repo and demo links, link the Hackatime project the hours come from (software only), attach a screenshot people can actually see something in, and submit. A submission freezes the state being reviewed, so submit when it is the thing you want reviewed. Up to ${MAX_PENDING_SUBMISSIONS_PER_USER} of your submissions can be awaiting review at once. Up to ${MAX_PROJECT_MEMBERS} builders can share a project: you plus up to ${MAX_COLLABORATORS_PER_PROJECT} collaborators. After a project is approved you can ship it again with new hours: its project page then lets you change the linked Hackatime projects, the demo link and the screenshot. While a project is in review nothing on it can be changed.

HACKATIME AND CLAIMED PROJECTS
Hackatime is Hack Club's time tracker at hackatime.hackclub.com. Link it to Embassy with the same email or the same Hack Club Slack account, keep the editor plugin running while you code, and claim your Hackatime projects on your Embassy project. Software hours only count when they come from Hackatime. Hardware is the exception, see the journal section below.

WHAT REVIEWERS LOOK FOR
Every project is read by a person. They open your repo, follow the README, check the hours, try the demo link, and read the journal if it is hardware. A project comes back when the README has no run instructions, the prose reads AI-written, the project does not run, it is a tutorial copy with nothing new in it, the demo link is dead, or the hours do not line up with the commits. Using AI is allowed when you disclose it; shipping a project you cannot explain is not. A rejection is not a ban: fix the reason and submit again, the second review is usually quick. Your project page shows what stage the review is at.

JOURNALS AND LAPSE FOR HARDWARE
Journals are only for hardware; software projects do not need one, their hours come from Hackatime. Every hardware working session gets a journal entry: what you did, what broke, and screenshots when the change is visual. Hardware projects have no editor to sit in: record each sitting with Lapse at lapse.hackclub.com, which films a timelapse of your bench, then write the journal entry in Embassy for that session and attach the Lapse. Your hours are the time on the attached Lapses plus any unrecorded time you type into the entry. Both are accepted, but reviewers can cut typed time heavily, while Lapse time rarely gets cut if the work is good. One project, one program: the same hardware project cannot also be submitted to another Hack Club hardware program.

STREAKS AND FREEZES
A streak day is ${streakDayHours} hour or more across your claimed Hackatime projects in the same UTC day. Miss a day and the streak starts from zero again. Freezes cover missed days by themselves while you have some left, also several days in a row, and everyone starts with one for free. You can also freeze today for ${STREAK_FREEZE_COST} stamps from the leaderboard page, which shows the longest live streaks right now.

SHOP
Stamps are spent in the shop at /me/shop. Prices depend on where you live, taken from your Hack Club Auth address. The regions are: ${regionList}. Orders are sourced and shipped by hand. ${termsText} The Orders view on the shop page shows which stage your order is at. Cards are printed and posted in batches, so the wait is usually weeks, not days, only one of the same card can be ordered per person, and the address has to be one that can receive mail.

GIFTS AND TIPS
Anything giftable in the shop can be bought As a gift: you pay the stamps, choose the region your friend lives in and add a short message, and you get a code. Your friend redeems the code at /me/gift. You can cancel a gift that has not been redeemed yet and get your stamps back, and up to ${giftMaxOpen} gifts can be waiting at once. Leftover stamps can also be given to the reviewers with the Tip the reviewers card in the shop: they share all of it, tips cannot be taken back and do not change reviews.

REFERRALS
Your referral link is on /me/referrals. Anyone who signs up through it shows up there as passive, and turns active once they ship a project with ${activeReferralMinHours} hours or more approved. Active referrals count toward stickers. A referral code only attaches in the first ${referralAttachWindowDays} days after someone signs up.

COMMUNITY GOALS
Community goals are timed challenges where everyone's tracked hours count together toward a target: hours logged, and sometimes hours shipped too. Some goals lock a shop item until the community reaches the target. The goal card on /me and on the item page shows the deadline and the minutes you added yourself.

EXPLORE AND PROFILES
/me/explore shows what everyone shipped. You can upvote projects that are not yours; votes do not change reviews or stamps. Makers can have a public profile page with their projects and medals, and you can follow makers. Explore suggests a few makers above the projects.

WHERE TO GET HELP
The docs at /docs cover what shipping is, shipping software and hardware, Hackatime, journaling, Lapse, why projects come back, stamps, medals and common questions. The guides at /guides cover Git and GitHub, writing a README, building a website, Flask, Godot, GameMaker, and more resources. The Embassy channel here on Slack is the help place, and it is where the people who review projects also answer questions: ask with a link to the repo and the exact error text, not a screenshot of a screenshot. Account settings, including your Hackatime link, are at /me/settings.`;
}
