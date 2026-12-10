import { useEffect, useRef } from 'react';
import { PermitCard } from './PermitCard';

const CLAIMS = [
  {
    kicker: '01 — Cap',
    title: 'The cap is the whole story.',
    text: 'The agent can spend up to the cap. Not a cent more. The contract checks it on every spend.',
  },
  {
    kicker: '02 — Expiry',
    title: 'It ends on a date.',
    text: 'Every allowance has an expiry. After it, the contract treats the budget as gone.',
  },
  {
    kicker: '03 — Revoke',
    title: 'One call takes it back.',
    text: 'The owner revokes in a single transaction. The remaining budget drops to zero on the spot.',
  },
];

type PermitClaimsProps = {
  contractAddress: string;
  tokenAddress: string;
  tokenSymbol: string;
  ownerAddress: string | null;
  explorerUrl: string;
};

/**
 * The Permit, held full-bleed: one pinned subject while one bold claim at a
 * time scrolls over it — cap, expiry, revoke — then the field darkens into
 * the next section. A cinematic beat without video. The claims layer takes
 * no pointer events, so the card underneath stays clickable.
 *
 * Readability: a pinned card with its own text must never share pixels with
 * a claim headline, or both become unreadable. Two guards, one per layout:
 * desktop (≥1024px) is side-by-side — card on the right, claims in a left
 * column — so the two never collide and no dim is needed. On mobile the
 * viewport is too narrow to separate them, so the card dims while any claim
 * text crosses it: a scroll handler measures real rect intersection and the
 * section carries data-claims-dim, fading the card to 0.16 opacity. Between
 * claims the dim lifts, so the card's fields stay readable. On desktop the
 * rects never intersect, so the dim never fires there.
 */
export function PermitClaims({
  contractAddress,
  tokenAddress,
  tokenSymbol,
  ownerAddress,
  explorerUrl,
}: PermitClaimsProps) {
  const sectionRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    let raf = 0;
    let lastDim = false;
    const update = () => {
      const card = section.querySelector('.permit-claims-card');
      if (!card) return;
      // Only active while the section is on screen.
      const sectionRect = section.getBoundingClientRect();
      if (sectionRect.bottom < 0 || sectionRect.top > window.innerHeight) {
        if (lastDim) {
          section.removeAttribute('data-claims-dim');
          lastDim = false;
        }
        return;
      }
      const cardRect = card.getBoundingClientRect();
      const texts = section.querySelectorAll(
        '.permit-claim-kicker, .permit-claim-title, .permit-claim-text',
      );
      const pad = 6;
      let dim = false;
      for (const el of Array.from(texts)) {
        const r = el.getBoundingClientRect();
        if (
          r.bottom > cardRect.top + pad &&
          r.top < cardRect.bottom - pad &&
          r.right > cardRect.left + pad &&
          r.left < cardRect.right - pad
        ) {
          dim = true;
          break;
        }
      }
      if (dim !== lastDim) {
        lastDim = dim;
        if (dim) section.setAttribute('data-claims-dim', 'true');
        else section.removeAttribute('data-claims-dim');
      }
    };
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  return (
    <section className="permit-claims" aria-label="The Permit, up close" ref={sectionRef}>
      <div className="permit-claims-pin">
        <div className="permit-claims-card">
          <PermitCard
            contractAddress={contractAddress}
            tokenAddress={tokenAddress}
            tokenSymbol={tokenSymbol}
            ownerAddress={ownerAddress}
            explorerUrl={explorerUrl}
          />
        </div>
      </div>

      <div className="permit-claims-scroll">
        {CLAIMS.map((claim) => (
          <div key={claim.kicker} className="permit-claim">
            <p className="permit-claim-kicker">{claim.kicker}</p>
            <h3 className="permit-claim-title">{claim.title}</h3>
            <p className="permit-claim-text">{claim.text}</p>
          </div>
        ))}
      </div>

      <div className="permit-claims-darken" aria-hidden="true" />
    </section>
  );
}
