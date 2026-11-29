import type { Handle } from 'remix/component'

import type { Resource } from '../data/content.ts'
import { displayUrl } from '../ui/format.ts'
import { Arrow, Layout, type Frame } from '../ui/layout.tsx'
import { SectionHead } from '../ui/parts.tsx'

/** The websites the owner uses, grouped by category in the order the admin lists them. */
export function ToolsPage(handle: Handle<{ frame: Frame; resources: Resource[] }>) {
  return () => {
    let { frame, resources } = handle.props
    let name = frame.site?.name ?? ''
    let groups = new Map<string, Resource[]>()
    for (let item of resources) {
      let key = item.category || 'Other'
      groups.set(key, [...(groups.get(key) ?? []), item])
    }

    return (
      <Layout
        title={name ? `${name}: websites I use as a developer` : 'Tools'}
        description="Websites I use as a developer, grouped by what they are for."
        pageType="tools"
        frame={frame}
      >
        <section class="hero hero--page" aria-labelledby="hero-h" data-ruler-section="Intro">
          <div class="wrap hero__stack">
            <p class="term" data-enter="">
              <span aria-hidden="true">&gt;</span> ls tools/
            </p>
            <h1 id="hero-h" class="hero__title" data-split="" data-hero="">
              Tools I use
            </h1>
            <p class="lead" data-enter="">
              {resources.length > 0
                ? 'Websites I use as a developer, grouped by what they are for.'
                : 'Nothing is listed here yet.'}
            </p>
          </div>
        </section>
        {[...groups].map(([category, items], index) => (
          <section key={category} class="section section--tight" aria-labelledby={`tools-${index}`} data-ruler-section={category}>
            <div class="wrap">
              <SectionHead id={`tools-${index}`} title={category} />
              <ul class="tools">
                {items.map((item) => (
                  <li key={item.id} data-reveal="">
                    <a class="panel tool" href={item.url} target="_blank" rel="noopener noreferrer" data-cursor="link">
                      <span class="tool__name">
                        {item.name}
                        <Arrow />
                      </span>
                      {item.note ? <span class="tool__note">{item.note}</span> : null}
                      <span class="tool__host">{displayUrl(item.url)}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          </section>
        ))}
      </Layout>
    )
  }
}
