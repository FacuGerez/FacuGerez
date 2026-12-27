// Genera las tarjetas de estadísticas del README con datos de la API de GitHub.
// Uso: GITHUB_TOKEN=... node scripts/stats.mjs <usuario> <carpeta de salida>
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [login, outDir] = process.argv.slice(2);

async function query(query, variables) {
	const response = await fetch('https://api.github.com/graphql', {
		method: 'POST',
		headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({ query, variables: { login, ...variables } }),
	});
	const { data, errors } = await response.json();
	if (!response.ok || errors) throw new Error(`GitHub ${response.status}: ${JSON.stringify(errors)}`);
	return data.user;
}

const CALENDAR = 'contributionCalendar { totalContributions weeks { contributionDays { date contributionCount weekday } } }';

const user = await query(`query($login: String!) { user(login: $login) {
	contributionsCollection { contributionYears ${CALENDAR} }
	repositories(first: 100, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
		nodes { languages(first: 10, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name color } } } }
	}
} }`);

// Rachas: se recorren todos los años, porque la API devuelve como máximo uno por consulta
const days = new Map();
for (const year of user.contributionsCollection.contributionYears) {
	const { contributionsCollection } = await query(
		`query($login: String!, $from: DateTime!, $to: DateTime!) { user(login: $login) {
			contributionsCollection(from: $from, to: $to) { ${CALENDAR} } } }`,
		{ from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` },
	);
	for (const week of contributionsCollection.contributionCalendar.weeks) {
		for (const day of week.contributionDays) days.set(day.date, day.contributionCount);
	}
}
const today = new Date().toISOString().slice(0, 10);
const counts = [...days].filter(([date]) => date <= today).sort(([a], [b]) => a.localeCompare(b)).map(([, count]) => count);
const allTime = counts.reduce((sum, count) => sum + count, 0);
let longest = 0;
let run = 0;
for (const count of counts) {
	run = count > 0 ? run + 1 : 0;
	longest = Math.max(longest, run);
}
// El día de hoy sin aportes todavía no corta la racha
if (counts.at(-1) === 0) counts.pop();
const current = counts.length - 1 - counts.findLastIndex((count) => count === 0);

const totals = new Map();
for (const { languages } of user.repositories.nodes) {
	for (const { size, node } of languages.edges) {
		const entry = totals.get(node.name) ?? { name: node.name, color: node.color ?? '#a78bfa', size: 0 };
		entry.size += size;
		totals.set(node.name, entry);
	}
}
const languages = [...totals.values()].sort((a, b) => b.size - a.size).slice(0, 6);
const languageTotal = languages.reduce((sum, { size }) => sum + size, 0);

const card = (height, title, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="${height}" viewBox="0 0 840 ${height}" role="img" aria-label="${title}" font-family="system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#0c0014"/><stop offset=".6" stop-color="#1d0647"/><stop offset="1" stop-color="#3d007a"/></linearGradient></defs>
<rect x=".5" y=".5" width="839" height="${height - 1}" rx="16" fill="url(#bg)" stroke="#7c5cc4"/>
${body}
</svg>
`;

const calendar = user.contributionsCollection.contributionCalendar;
const figures = [
	[calendar.totalContributions, 'Contributions, last year', 'Contribuciones, último año'],
	// Sin racha activa se muestra el total histórico
	current > 0
		? [current, 'Current streak (days)', 'Racha actual (días)']
		: [allTime, 'Contributions, all time', 'Contribuciones, total'],
	[longest, 'Longest streak (days)', 'Racha más larga (días)'],
];
const max = Math.max(1, ...calendar.weeks.flatMap((week) => week.contributionDays.map((day) => day.contributionCount)));
const SHADES = ['#4c2a85', '#7440c9', '#a06bff', '#d9c4ff'];
const cells = calendar.weeks.flatMap((week, x) =>
	week.contributionDays.map(({ contributionCount: count, weekday }) => {
		const fill = count === 0 ? '#ffffff14' : SHADES[Math.min(3, Math.floor(Math.sqrt(count / max) * 4))];
		return `<rect x="${32 + x * 14.7}" y="${150 + weekday * 14.7}" width="11.5" height="11.5" rx="3" fill="${fill}"/>`;
	}),
);

let offset = 32;
const bars = languages.map(({ size, color }) => {
	const width = (size / languageTotal) * 776;
	const bar = `<rect x="${offset}" y="58" width="${width}" height="14" fill="${color}"/>`;
	offset += width;
	return bar;
});

mkdirSync(outDir, { recursive: true });
writeFileSync(
	join(outDir, 'activity.svg'),
	card(
		276,
		figures.map(([value, label]) => `${label}: ${value}`).join('. '),
		figures
			.map(
				([value, en, es], i) => `<g text-anchor="middle" transform="translate(${140 + i * 280} 0)">
<text y="62" fill="#fff" font-size="40" font-weight="800">${value}</text>
<text y="92" fill="#e4d8f7" font-size="15">${en}</text>
<text y="114" fill="#bba8d8" font-size="13">${es}</text></g>`,
			)
			.join('\n') + cells.join(''),
	),
);
writeFileSync(
	join(outDir, 'languages.svg'),
	card(
		146,
		`Languages: ${languages.map(({ name }) => name).join(', ')}`,
		`<text x="32" y="38" fill="#fff" font-size="16" font-weight="700">Languages in my public repos · Lenguajes en mis repos públicos</text>
<clipPath id="bar"><rect x="32" y="58" width="776" height="14" rx="7"/></clipPath><g clip-path="url(#bar)">${bars.join('')}</g>
${languages
	.map(
		({ name, color, size }, i) => `<circle cx="${38 + i * 130}" cy="102" r="6" fill="${color}"/>
<text x="${50 + i * 130}" y="107" fill="#fff" font-size="14">${name}</text>
<text x="${50 + i * 130}" y="126" fill="#bba8d8" font-size="13">${((size / languageTotal) * 100).toFixed(1)}%</text>`,
	)
	.join('\n')}`,
	),
);
console.log({ total: calendar.totalContributions, current, longest, languages: languages.map(({ name }) => name) });
