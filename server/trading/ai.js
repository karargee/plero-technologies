// Chooses which AI does the work: Claude if its key is set, otherwise Google Gemini.
import * as claude from './claude.js';
import * as gemini from './gemini.js';

export const provider = () => (claude.hasKey() ? 'claude' : gemini.hasGemini() ? 'gemini' : null);
const ai = () => (provider() === 'claude' ? claude : gemini);

export const glance = (request) => ai().glance(request);
export const analyseChart = (request) => ai().analyseChart(request);
export const askAbout = (request) => ai().askAbout(request);
export const research = (question, facts) => ai().research(question, facts);

/** Whether the chosen AI may be offered to a visitor in this country. */
export const allowedIn = (country) => provider() !== 'gemini' || !gemini.closedIn(country);
