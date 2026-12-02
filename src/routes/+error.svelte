<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button';

	let offline = $state(false);
	onMount(() => {
		offline = !navigator.onLine;
	});

	const title = $derived(
		offline
			? 'Ingen nettilkobling'
			: page.status === 404
				? 'Fant ikke siden'
				: 'Noe gikk galt'
	);
	const detail = $derived(
		offline
			? 'Koble til Wi-Fi eller mobildata, og prøv igjen.'
			: page.status === 404
				? 'Lenken er feil, eller siden finnes ikke lenger.'
				: 'Siden lastet ikke. Prøv igjen om litt.'
	);
</script>

<svelte:head>
	<title>{title} – Mixster</title>
</svelte:head>

<div
	class="mx-auto flex min-h-dvh max-w-lg flex-col justify-end px-6 pt-safe pb-safe"
>
	<div class="mb-auto pt-[30dvh]">
		<h1 class="text-[34px] leading-tight font-bold tracking-tight">{title}</h1>
		<p class="mt-2 text-[17px] text-muted">{detail}</p>
	</div>
	<div class="flex flex-col gap-3 pb-4">
		<Button onclick={() => location.reload()}>Prøv igjen</Button>
		<Button href="/" variant="secondary">Til forsiden</Button>
	</div>
</div>
